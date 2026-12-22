import cors from 'cors';
import express from 'express';
import multer from 'multer';
import { spawn, execFile, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { buildOpenFpgaArgs, quoteCommand } from '../shared/command.js';
import { readImage, type ImageInfo } from '../shared/imageInfo.js';
import { browseCommand } from './browse.js';
import { JobStore } from './jobStore.js';
import { defaultOperationForm, type CatalogKind, type DetectedFpga, type HealthResponse, type JobEvent, type JobStatus, type JobSummary, type OperationForm, type ProgrammerDetectResponse, type ProgrammerScanResponse, type ScannedProgrammer } from '../shared/types.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
function detectGuiRoot(): string {
  const sourceRoot = path.resolve(moduleDir, '..');
  if (existsSync(path.join(sourceRoot, 'package.json'))) return sourceRoot;
  return path.resolve(moduleDir, '..', '..', '..');
}
const guiRoot = process.env.OFL_GUI_ROOT ? path.resolve(process.env.OFL_GUI_ROOT) : detectGuiRoot();
const dataRoot = process.env.OFL_DATA_DIR ? path.resolve(process.env.OFL_DATA_DIR) : guiRoot;
const repoRoot = process.env.OFL_REPO_ROOT ? path.resolve(process.env.OFL_REPO_ROOT) : path.resolve(guiRoot, '..');
const uploadDir = path.join(dataRoot, 'uploads');
const configPath = path.join(dataRoot, '.openfpgaloader-gui.json');
mkdirSync(uploadDir, { recursive: true });

interface ServerConfig { executablePath?: string }
interface Job extends JobSummary { events: JobEvent[]; listeners: Set<Response>; process?: ChildProcessWithoutNullStreams }

const store = new JobStore(path.join(dataRoot, 'jobs'));
const jobs = new Map<string, Job>(store.load().map(job => [job.id, { ...job, listeners: new Set<Response>() }]));
const app = express();
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${file.originalname.replace(/[^A-Za-z0-9._-]/g, '_')}`)
  }),
  limits: { fileSize: 1024 * 1024 * 1024 }
});

const loopbackOrigin = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;
// Loopback origins that may show the page in a frame (space separated), for a local application that embeds this one.
const embedOrigins = (process.env.OFL_EMBED_ORIGINS ?? '').split(/\s+/).filter(origin => loopbackOrigin.test(origin));
const frameAncestors = embedOrigins.length ? embedOrigins.join(' ') : "'none'";
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || loopbackOrigin.test(origin))
}));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (embedOrigins.length === 0) res.setHeader('X-Frame-Options', 'DENY');
  if (!req.path.startsWith('/api/')) {
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors " + frameAncestors);
  }
  const origin = req.headers.origin;
  if (origin && !loopbackOrigin.test(origin)) return res.status(403).json({ error: 'Cross-origin access denied' });
  next();
});
app.use(express.json({ limit: '2mb' }));

function loadConfig(): ServerConfig {
  try { return JSON.parse(readFileSync(configPath, 'utf8')) as ServerConfig; } catch { return {}; }
}
function saveConfig(config: ServerConfig) { writeFileSync(configPath, JSON.stringify(config, null, 2)); }
function isWindows() { return process.platform === 'win32'; }
function executableName() { return isWindows() ? 'openFPGALoader.exe' : 'openFPGALoader'; }
function cliEnv(executable: string): NodeJS.ProcessEnv {
  if (process.env.OPENFPGALOADER_DATA_DIR) return process.env;
  const dataDir = path.join(path.dirname(path.resolve(executable)), 'share', 'openFPGALoader');
  return existsSync(dataDir) ? { ...process.env, OPENFPGALOADER_DATA_DIR: dataDir } : process.env;
}
function nestedBuildExecutables(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => path.join(directory, entry.name, executableName()));
}
function executableCandidates(): string[] {
  const configured = loadConfig().executablePath;
  const envPath = process.env.OPENFPGALOADER_EXECUTABLE;
  return [
    configured,
    envPath,
    path.join(repoRoot, 'build', executableName()),
    path.join(repoRoot, 'build', 'src', executableName()),
    ...nestedBuildExecutables(path.join(repoRoot, 'build')),
    path.join(repoRoot, 'out', executableName()),
    path.join(repoRoot, 'out', 'build', 'windows-release-static-full', executableName()),
    path.join(repoRoot, 'out', 'build', 'windows-debug-full', executableName()),
    path.join(repoRoot, 'out', 'build', 'windows-debug-minimal', executableName()),
    ...nestedBuildExecutables(path.join(repoRoot, 'out', 'build')),
    path.join(guiRoot, 'runtime', executableName()),
    executableName(),
    'openFPGALoader'
  ].filter((v): v is string => Boolean(v));
}
function canExecute(candidate: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(candidate, ['--version'], { timeout: 4000, windowsHide: true }, (error) => resolve(!error));
  });
}
async function resolveExecutable(): Promise<string | null> {
  for (const candidate of executableCandidates()) {
    if (!candidate) continue;
    if (path.isAbsolute(candidate) || candidate.includes(path.sep) || candidate.includes('/')) {
      if (!existsSync(candidate)) continue;
      const resolved = path.resolve(candidate);
      if (await canExecute(resolved)) return resolved;
      continue;
    }
    if (await canExecute(candidate)) return candidate;
  }
  return null;
}
async function executableVersion(executable: string | null): Promise<string> {
  if (!executable) return '';
  return new Promise((resolve) => {
    execFile(executable, ['--version'], { timeout: 5000, windowsHide: true }, (error, stdout, stderr) => {
      resolve(error ? '' : `${stdout}${stderr}`.trim());
    });
  });
}
interface QuickResult {
  code: number | null;
  output: string;
  stdout: string;
  stderr: string;
  executable?: string;
  error?: string;
}
async function runQuick(args: string[]): Promise<QuickResult> {
  const executable = await resolveExecutable();
  if (!executable) return { code: null, output: '', stdout: '', stderr: '', error: 'openFPGALoader executable was not found. Configure its path first.' };
  return new Promise((resolve) => {
    execFile(executable, args, { timeout: 20000, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: cliEnv(executable) }, (error, stdout, stderr) => {
      const err = error && !stdout && !stderr ? error.message : undefined;
      resolve({
        code: typeof error?.code === 'number' ? error.code : error ? 1 : 0,
        output: `${stdout}${stderr}`,
        stdout,
        stderr,
        executable,
        error: err
      });
    });
  });
}
function publicJob(job: Job): JobSummary {
  const { events: _events, listeners: _listeners, process: _process, ...summary } = job;
  return summary;
}
function pushEvent(job: Job, type: JobEvent['type'], data: string) {
  const event: JobEvent = { type, data, at: new Date().toISOString() };
  job.events.push(event);
  if (job.events.length > 5000) job.events.splice(0, job.events.length - 5000);
  for (const res of job.listeners) res.write(`event: ${type}\ndata: ${JSON.stringify(event)}\n\n`);
}
function setStatus(job: Job, status: JobStatus, extra: Partial<Job> = {}) {
  Object.assign(job, extra, { status });
  pushEvent(job, 'status', status);
  store.save(job);
}
function normalizeForm(input: Partial<OperationForm> | undefined): OperationForm {
  return { ...defaultOperationForm, ...(input ?? {}), miscDevices: Array.isArray(input?.miscDevices) ? input!.miscDevices : [] };
}

function normalizeVidPid(value: string): string {
  const match = value.match(/0x([0-9a-f]{4}):(?:0x)?([0-9a-f]{4})/i);
  return match ? `0x${match[1].toLowerCase()}:0x${match[2].toLowerCase()}` : value.trim().toLowerCase();
}

function parseCableVidPids(output: string): Map<string, string[]> {
  const cables = new Map<string, string[]>();
  for (const line of output.replace(/\r/g, '').split('\n')) {
    const match = line.trim().match(/^(\S+)\s+0x([0-9a-f]{4}):(0x)?([0-9a-f]{4})\s*$/i);
    if (!match) continue;
    const key = `0x${match[2].toLowerCase()}:0x${match[4].toLowerCase()}`;
    const names = cables.get(key) ?? [];
    names.push(match[1]);
    cables.set(key, names);
  }
  return cables;
}

type ScanRow = Omit<ScannedProgrammer, 'matchingCables'>;
function parseScanUsbOutput(output: string): ScanRow[] {
  const lines = output.replace(/\r/g, '').split('\n').filter(line => line.trim().length > 0);
  const headerIndex = lines.findIndex(line => line.includes('vid:pid') && line.includes('probe_type'));
  if (headerIndex < 0) return [];
  const header = lines[headerIndex];
  const labels = ['Bus', 'device', 'vid:pid', 'probe_type', 'manufacturer', 'serial', 'product', 'open_error'];
  // open_error is printed only by newer versions; without it product runs to the end of the line.
  const starts = labels.map(label => header.indexOf(label));
  if (starts.slice(0, 7).some(index => index < 0)) return [];

  const column = (line: string, index: number) => {
    const start = starts[index];
    if (start < 0) return '';
    const end = starts.slice(index + 1).find(next => next >= 0);
    return line.slice(start, end).trim();
  };

  return lines.slice(headerIndex + 1).map(line => {
    if (!/^\s*\d+\s+\d+/.test(line)) return null;
    const vidPid = normalizeVidPid(column(line, 2));
    if (!/^0x[0-9a-f]{4}:0x[0-9a-f]{4}$/.test(vidPid)) return null;
    return {
      bus: column(line, 0),
      device: column(line, 1),
      vidPid,
      probeType: column(line, 3),
      manufacturer: column(line, 4),
      serial: column(line, 5),
      product: column(line, 6),
      openError: column(line, 7)
    };
  }).filter((row): row is ScanRow => row !== null);
}

function parseDetectedFpgas(output: string): DetectedFpga[] {
  const devices: DetectedFpga[] = [];
  let current: DetectedFpga | null = null;
  const finish = () => {
    if (current) devices.push(current);
    current = null;
  };

  for (const line of output.replace(/\r/g, '').split('\n')) {
    const indexMatch = line.match(/^index\s+(\d+):\s*$/);
    if (indexMatch) {
      finish();
      current = { index: Number(indexMatch[1]) };
      continue;
    }
    if (!current) continue;
    const field = line.trim().match(/^(idcode|manufacturer|family|model|type|irlength)\s+(.+)$/);
    if (!field) continue;
    const key = field[1] as keyof Omit<DetectedFpga, 'index'>;
    current[key] = field[2].trim();
  }
  finish();
  return devices;
}

function usableSerial(serial: string): boolean {
  const trimmed = serial.trim();
  return trimmed.length > 0 && !trimmed.startsWith('<');
}

app.get('/api/health', async (_req, res) => {
  const executable = await resolveExecutable();
  const response: HealthResponse = {
    executablePath: loadConfig().executablePath ?? executableName(),
    resolvedExecutable: executable,
    available: Boolean(executable),
    version: await executableVersion(executable),
    platform: process.platform
  };
  res.json(response);
});

app.post('/api/config', async (req, res) => {
  const executablePath = String(req.body?.executablePath ?? '').trim();
  saveConfig({ executablePath: executablePath || undefined });
  const executable = await resolveExecutable();
  res.json({ ok: true, executablePath, resolvedExecutable: executable, available: Boolean(executable) });
});

app.post('/api/preview', (req, res) => {
  const form = normalizeForm(req.body?.form);
  const args = buildOpenFpgaArgs(form);
  res.json({ args, command: quoteCommand(loadConfig().executablePath || executableName(), args) });
});

app.get('/api/catalog/:kind', async (req, res) => {
  const kind = req.params.kind as CatalogKind;
  const flags: Record<CatalogKind, string> = { boards: '--list-boards', cables: '--list-cables', fpga: '--list-fpga', flash: '--list-flash' };
  if (!flags[kind]) return res.status(400).json({ error: 'Unknown catalog kind' });
  const result = await runQuick([flags[kind]]);
  if (result.error) return res.status(503).json({ error: result.error });
  res.json({ kind, output: result.output, code: result.code });
});

app.post('/api/programmers/scan', async (_req, res) => {
  const scan = await runQuick(['--scan-usb']);
  if (scan.error) return res.status(503).json({ error: scan.error });
  const cables = await runQuick(['--list-cables']);
  const cableMap = cables.error ? new Map<string, string[]>() : parseCableVidPids(cables.stdout);
  const programmers: ScannedProgrammer[] = parseScanUsbOutput(scan.stdout).map(row => ({
    ...row,
    matchingCables: cableMap.get(row.vidPid) ?? []
  }));
  const response: ProgrammerScanResponse = {
    programmers,
    output: scan.stdout,
    errorOutput: scan.stderr,
    code: scan.code,
    scanCommand: scan.executable ? [scan.executable, '--scan-usb'] : [],
    cablesCommand: cables.executable ? [cables.executable, '--list-cables'] : []
  };
  res.json(response);
});

app.post('/api/programmers/detect', async (req, res) => {
  const cable = String(req.body?.cable ?? '').trim();
  if (!cable) return res.status(400).json({ error: 'A cable profile is required before detecting FPGAs.' });

  const serial = String(req.body?.usbSerialNum ?? '').trim();
  const busdev = String(req.body?.busdevNum ?? '').trim();
  const args = ['--cable', cable];
  if (usableSerial(serial)) args.push('--usb-serial-num', serial);
  else if (busdev) args.push('--busdev-num', busdev);
  args.push('--detect');

  const result = await runQuick(args);
  if (result.error) return res.status(503).json({ error: result.error });
  const response: ProgrammerDetectResponse = {
    devices: parseDetectedFpgas(result.stdout),
    output: result.stdout,
    errorOutput: result.stderr,
    code: result.code,
    command: result.executable ? [result.executable, ...args] : []
  };
  res.json(response);
});


// Whether a path the form names is a file, for the checks before Run; relative paths are taken from
// the folder openFPGALoader runs in.
let lastImage: { key: string; image: ImageInfo; sha256: string } | undefined;
function inspectImage(file: string, info: { size: number; mtimeMs: number }) {
  if (info.size > 256 * 1024 * 1024) return undefined;
  const key = `${file}|${info.size}|${info.mtimeMs}`;
  if (lastImage?.key !== key) {
    const bytes = readFileSync(file);
    lastImage = { key, image: readImage(bytes, file), sha256: createHash('sha256').update(bytes).digest('hex') };
  }
  return lastImage;
}

app.get('/api/file', (req, res) => {
  const wanted = String(req.query.path ?? '').trim();
  if (!wanted) return res.json({ exists: false });
  const resolved = path.resolve(repoRoot, wanted);
  try {
    const info = statSync(resolved);
    const inside = info.isFile() ? inspectImage(resolved, info) : undefined;
    res.json({ exists: info.isFile(), directory: info.isDirectory(), size: info.size, modified: info.mtime.toISOString(), path: resolved,
      image: inside?.image, sha256: inside?.sha256 });
  } catch {
    res.json({ exists: false, path: resolved });
  }
});

// Body: { save, name }. save asks for a file to write (Read flash); name starts the dialog at the field's path,
// relative paths taken from the folder openFPGALoader runs in.
app.post('/api/browse', (req, res) => {
  const save = Boolean(req.body?.save);
  const typed = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const command = browseCommand({ save, name: typed ? path.resolve(repoRoot, typed) : '' });
  if (!command) return res.status(501).json({ error: 'No file dialog here: on Linux install zenity or kdialog, or type the path.' });
  execFile(command.executable, command.args, { timeout: 120000, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
    if (error) {
      if (process.platform === 'win32') return res.status(500).json({ error: stderr.trim() || error.message });
      if (!stdout.trim()) return res.json({ cancelled: true });
      return res.status(500).json({ error: stderr.trim() || error.message });
    }
    const selectedPath = stdout.replace(/^\uFEFF/, '').trim();
    if (!selectedPath) return res.json({ cancelled: true });
    res.json({ path: selectedPath });
  });
});

app.post('/api/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  res.json({ path: req.file.path, originalName: req.file.originalname, size: req.file.size });
});

app.post('/api/jobs', async (req, res) => {
  const executable = await resolveExecutable();
  if (!executable) return res.status(503).json({ error: 'openFPGALoader executable was not found. Set the executable path in Settings.' });
  const form = normalizeForm(req.body?.form);
  const utility = String(req.body?.utility ?? '');
  const args = utility === 'help' ? ['--help'] : utility === 'version' ? ['--version'] : buildOpenFpgaArgs(form);
  const now = new Date().toISOString();
  const job: Job = {
    id: randomUUID(), status: 'queued', command: [executable, ...args], createdAt: now,
    events: [], listeners: new Set<Response>()
  };
  jobs.set(job.id, job);
  pushEvent(job, 'meta', quoteCommand(executable, args));

  const child = spawn(executable, args, { cwd: repoRoot, windowsHide: true, shell: false, env: cliEnv(executable) });
  job.process = child;
  job.startedAt = new Date().toISOString();
  setStatus(job, 'running');
  child.stdout.on('data', chunk => pushEvent(job, 'stdout', chunk.toString()));
  child.stderr.on('data', chunk => pushEvent(job, 'stderr', chunk.toString()));
  child.on('error', error => {
    pushEvent(job, 'error', error.message);
    setStatus(job, 'failed', { endedAt: new Date().toISOString() });
  });
  child.on('close', (exitCode, signal) => {
    const endedAt = new Date().toISOString();
    if (signal) setStatus(job, 'stopped', { endedAt, exitCode, signal });
    else setStatus(job, exitCode === 0 ? 'succeeded' : 'failed', { endedAt, exitCode, signal });
  });

  res.status(201).json(publicJob(job));
});

app.get('/api/jobs', (_req, res) => {
  res.json([...jobs.values()].map(publicJob).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
});

app.get('/api/jobs/:id/events', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write(': connected\n\n');
  for (const event of job.events) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  job.listeners.add(res);
  req.on('close', () => job.listeners.delete(res));
});

app.post('/api/jobs/:id/stop', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.process && job.status === 'running') {
    job.process.kill();
    pushEvent(job, 'meta', 'Stop requested by user');
  }
  res.json(publicJob(job));
});

const publicDir = path.join(guiRoot, 'dist', 'public');
app.use(express.static(publicDir));
app.get('*', (_req, res, next) => {
  const index = path.join(publicDir, 'index.html');
  if (existsSync(index)) res.sendFile(index); else next();
});

const port = Number(process.env.PORT ?? 8787);
app.listen(port, '127.0.0.1', () => {
  console.log(`openFPGALoader Control Center API listening on http://127.0.0.1:${port}`);
});
