import { askSure } from './askSure';
import { SideRail } from './SideRail';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { buildOpenFpgaArgs, quoteCommand } from '../shared/command';
import { parseBoardList, planAutofill } from '../shared/autofill';
import { copyItem, openMenu } from './contextMenu';
import { compareWithChip, type ImageInfo } from '../shared/imageInfo';
import { diagnose, statusWord } from '../shared/startupDoctor';
import { defaultOperationForm, type CatalogKind, type DetectedFpga, type HealthResponse, type JobEvent, type JobStatus, type JobSummary, type OperationForm, type ProgramMode, type ProgrammerDetectResponse, type ProgrammerScanResponse, type ScannedProgrammer } from '../shared/types';

type Tab = 'program' | 'hardware' | 'flash' | 'diagnostics' | 'xvc' | 'catalogs' | 'settings';
type CatalogState = Partial<Record<CatalogKind, { output: string; loading: boolean; error?: string }>>;
type CommandLogEntry = { at: string; label: string; command: string };

const tabs: Array<{ id: Tab; label: string; detail: string; icon: string }> = [
  { id: 'program', label: 'Program', detail: 'Bitstream delivery', icon: 'M13 3L5 14h6l-1 7 8-11h-6z' },
  { id: 'hardware', label: 'Hardware', detail: 'Probe and transport', icon: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4' },
  { id: 'flash', label: 'Flash', detail: 'Non-volatile memory', icon: 'M6 5h12v14H6zM10 9h4M10 12h4M10 15h4M3 8h3M3 12h3M3 16h3M18 8h3M18 12h3M18 16h3' },
  { id: 'diagnostics', label: 'Diagnostics', detail: 'Detection and inspection', icon: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13M15.500 15.500L21 21' },
  { id: 'xvc', label: 'XVC + MCU', detail: 'Servers and microcontrollers', icon: 'M4 4h16v6H4zM4 14h16v6H4zM7 7h.5M7 17h.5' },
  { id: 'catalogs', label: 'Catalogs', detail: 'Supported devices', icon: 'M4 6h16M4 12h16M4 18h10' },
  { id: 'settings', label: 'Settings', detail: 'Executable and environment', icon: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M12 2v3M12 19v3M2 12h3M19 12h3M4.900 4.900l2.100 2.100M17 17l2.100 2.100M19.100 4.900L17 7M7 17l-2.100 2.100' }
];

/** The options each page holds. A page whose options are not at their defaults shows how many: they are in the command
 *  even while another page is open. (The programmer's serial number and bus are in the summary of the Program page.) */
const pageOptions: Partial<Record<Tab, Array<keyof OperationForm>>> = {
  hardware: ['dfu', 'spi', 'invertReadEdge', 'altsetting', 'pins', 'vid', 'pid', 'cableIndex', 'ftdiSerial', 'ftdiChannel', 'statusPin', 'bridge', 'probeFirmware', 'skipProbeFirmwareUpload', 'xpcuDirectXp2Firmware', 'miscDevices'],
  flash: ['targetFlash', 'dumpFormat', 'quadMode', 'externalFlashType', 'flashSector', 'fileSize', 'externalFlash', 'detectExternalFlash', 'skipLoadBridge', 'skipReset', 'protectFlash', 'unprotectFlash', 'bulkErase'],
  diagnostics: ['detect', 'scanUsb', 'readDna', 'readXadc', 'readRegister'],
  xvc: ['xvc', 'ip', 'port', 'mcufw', 'userFlash', 'conmcu'],
  settings: ['verbose', 'verboseLevel', 'quiet', 'forceTerminalMode']
};
const fileOptions: Array<keyof OperationForm> = ['secondaryBitstream', 'fileType', 'fpgaPart'];
const targetOptions: Array<keyof OperationForm> = ['device', 'freq', 'indexChain', 'offset'];

function changedOptions(form: OperationForm, names: Array<keyof OperationForm> = []): number {
  return names.filter(name => String(form[name] ?? '').trim() !== String(defaultOperationForm[name] ?? '').trim()).length;
}

const catalogLabels: Record<CatalogKind, string> = {
  boards: 'Boards', cables: 'Cables', fpga: 'FPGAs', flash: 'SPI flash'
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? `${response.status} ${response.statusText}`);
  return data as T;
}

function joinLines(lines: string[]) {
  return lines.filter(Boolean).join('\n');
}

function formatCommand(command: string[]): string {
  if (command.length === 0) return '';
  return quoteCommand(command[0], command.slice(1));
}

function usableSerial(serial: string): boolean {
  return serial.trim().length > 0 && !serial.trim().startsWith('<');
}

function formatDetectedDevice(device: DetectedFpga): string {
  return [device.manufacturer, device.family, device.model].filter(Boolean).join(' ') || device.type || device.idcode || `index ${device.index}`;
}

function programmerKey(programmer: ScannedProgrammer): string {
  return `${programmer.bus}:${programmer.device}:${programmer.vidPid}`;
}

/** The cable profile a probe most likely is: one named after its maker, else the plain FTDI one. */
function likelyCable(programmer: ScannedProgrammer): string {
  const cables = programmer.matchingCables;
  if (cables.length === 1) return cables[0];
  const words = `${programmer.manufacturer} ${programmer.product}`.toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length > 2);
  return cables.find(cable => words.includes(cable.toLowerCase())) ?? cables.find(cable => words.some(word => cable.toLowerCase().startsWith(word)))
    ?? (cables.includes('ft2232') && /2232|ftdi|debugger/i.test(`${programmer.probeType} ${programmer.product}`) ? 'ft2232' : '');
}

// Board-name stems of a probe's maker, for one-click board choices.
const makerBoards: Array<[RegExp, RegExp]> = [
  [/digilent/i, /^(basys|arty|nexys|cmod|zybo|zedboard|genesys|cora|eclypse|usb2sd)/i],
  [/sipeed/i, /^(tang|sipeed)/i],
  [/lattice/i, /^(ice|ecp5|machxo|crosslink|certus)/i],
  [/gowin/i, /^(tec0117|runber|gowin)/i],
  [/efinix/i, /^(trion|titanium|xyloni)/i],
  [/altera|intel|terasic/i, /^(de0|de10|de1|c5g|max10|cyc1000)/i],
];

function busdevSelector(programmer: ScannedProgrammer): string {
  return `${Number(programmer.bus)}:${Number(programmer.device)}`;
}

function clampPanelWidth(width: number): number {
  return Math.min(520, Math.max(130, width));
}

function storedPanelWidth(key: string, fallback: number): number {
  const value = Number(window.localStorage.getItem(key));
  return Number.isFinite(value) && value > 0 ? clampPanelWidth(value) : fallback;
}

function PanelResizer({ label, onDelta }: { label: string; onDelta: (delta: number) => void }) {
  return <div className="panel-resizer" role="separator" aria-label={label} aria-orientation="vertical" onMouseDown={event => {
    event.preventDefault();
    let lastX = event.clientX;
    const move = (moveEvent: MouseEvent) => {
      const delta = moveEvent.clientX - lastX;
      lastX = moveEvent.clientX;
      if (delta !== 0) onDelta(delta);
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.body.classList.remove('panel-resizing');
    };
    document.body.classList.add('panel-resizing');
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up, { once: true });
  }} />;
}

function Field({ label, hint, children, wide }: { label: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return <label className={wide ? 'field wide' : 'field'} title={hint}>
    <span>{label}{hint && <i className="hint-mark" aria-hidden="true">?</i>}</span>
    {children}
    {hint && <small className="sr-only">{hint}</small>}
  </label>;
}

type FileInfo = { exists: boolean; directory?: boolean; size?: number; modified?: string; path?: string; image?: ImageInfo; sha256?: string; };

function describeSize(bytes: number): string {
  return bytes >= 1 << 20 ? `${(bytes / (1 << 20)).toFixed(1)} MiB` : bytes >= 1024 ? `${(bytes / 1024).toFixed(0)} KiB` : `${bytes} bytes`;
}

const recentKey = 'ofl-recent-files';
function recentFiles(): string[] {
  try { const list = JSON.parse(window.localStorage.getItem(recentKey) ?? '[]'); return Array.isArray(list) ? list.filter(item => typeof item === 'string') : []; } catch { return []; }
}

const runLabels: Record<ProgramMode, string> = { 'write-sram': 'Load into SRAM', 'write-flash': 'Write to flash', 'dump-flash': 'Read flash to file', auto: 'Run' };

function TextField(props: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; hint?: string; wide?: boolean; type?: string; list?: string }) {
  return <Field label={props.label} hint={props.hint} wide={props.wide}>
    <input value={props.value} type={props.type ?? 'text'} placeholder={props.placeholder} spellCheck={false} list={props.list}
      onChange={event => props.onChange(event.target.value)} />
  </Field>;
}

const formKey = 'ofl-operation-form';
const tabIds: Tab[] = ['program', 'hardware', 'flash', 'diagnostics', 'xvc', 'catalogs', 'settings'];
const query = new URLSearchParams(window.location.search);
// Inside another application's frame the brand block is dropped: the host already says what this is.
const embedded = query.get('embed') === '1' || window.self !== window.top;

/** The last form of this browser, with what a link names on top: `?file=`, `?part=`, `?board=`, `?cable=`, `?mode=`.
 *  A link with a file begins a new job: the last job's board, part and mode are not the file's (and in the mode that
 *  reads the flash back, the file would be written over). */
function initialForm(): OperationForm {
  let form = defaultOperationForm;
  try {
    const stored = JSON.parse(window.localStorage.getItem(formKey) ?? 'null') as Partial<OperationForm> | null;
    if (stored && typeof stored === 'object') form = { ...defaultOperationForm, ...stored };
  } catch { /* a damaged entry is ignored */ }
  const named: Partial<OperationForm> = {};
  const file = query.get('file');
  if (file) Object.assign(named, { bitstream: file, board: '', fpgaPart: '', programMode: 'write-sram' });
  if (query.get('part')) named.fpgaPart = query.get('part') as string;
  if (query.get('board')) named.board = query.get('board') as string;
  if (query.get('cable')) named.cable = query.get('cable') as string;
  const mode = query.get('mode');
  if (mode === 'write-sram' || mode === 'write-flash' || (mode === 'dump-flash' && !file) || mode === 'auto') named.programMode = mode;
  return { ...form, ...named };
}

function initialTab(): Tab {
  const wanted = query.get('tab') as Tab | null;
  return wanted && tabIds.includes(wanted) ? wanted : 'program';
}

/** First column of a `--list-…` table, header line left out. */
function catalogNames(output: string): string[] {
  return output.split(/\r?\n/).slice(1).map(line => line.trim().split(/\s+/)[0]).filter(name => name && !name.startsWith('-'));
}

function SelectField(props: { label: string; value: string; onChange: (value: string) => void; options: Array<[string, string]>; hint?: string }) {
  return <Field label={props.label} hint={props.hint}>
    <select value={props.value} onChange={event => props.onChange(event.target.value)}>
      {props.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
  </Field>;
}

function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (value: boolean) => void; hint?: string }) {
  return <label className="toggle" title={hint}>
    <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
    <span className="switch" />
    <span>{label}</span>
  </label>;
}

function Card({ title, eyebrow, children, actions, wide, fill }: { title: string; eyebrow?: string; children: ReactNode; actions?: ReactNode; wide?: boolean; fill?: boolean }) {
  return <section className={`card${wide ? ' span' : ''}${fill ? ' fill' : ''}`}>
    <div className="card-head">
      <h2>{title}{eyebrow && <small>{eyebrow}</small>}</h2>
      {actions && <div className="card-actions">{actions}</div>}
    </div>
    {children}
  </section>;
}

function StatusPill({ status }: { status: JobStatus }) {
  return <span className={`status status-${status}`}>{status}</span>;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>(initialTab);
  const [form, setForm] = useState<OperationForm>(initialForm);
  const [catalogFilter, setCatalogFilter] = useState('');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState('');
  const [executableInput, setExecutableInput] = useState('');
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [selectedJobId, setSelectedJobId] = useState('');
  const [events, setEvents] = useState<JobEvent[]>([]);
  const [catalogs, setCatalogs] = useState<CatalogState>({});
  const [catalogKind, setCatalogKind] = useState<CatalogKind>('boards');
  const [programmerScan, setProgrammerScan] = useState<ProgrammerScanResponse | null>(null);
  const [programmerScanning, setProgrammerScanning] = useState(false);
  const [programmerCableChoices, setProgrammerCableChoices] = useState<Record<string, string>>({});
  const [fpgaDetections, setFpgaDetections] = useState<Record<string, ProgrammerDetectResponse>>({});
  const [detectingProgrammers, setDetectingProgrammers] = useState<Record<string, boolean>>({});
  // Boards that carry the FPGA each programmer reported (from the last scan's detect).
  const [detectedBoards, setDetectedBoards] = useState<Record<string, string[]>>({});
  const [commandLog, setCommandLog] = useState<CommandLogEntry[]>([]);
  const [jobsPanelWidth, setJobsPanelWidth] = useState(() => storedPanelWidth('ofl-jobs-panel-width', 188));
  const [commandLogWidth, setCommandLogWidth] = useState(() => storedPanelWidth('ofl-command-log-width', 250));
  const [browsingTarget, setBrowsingTarget] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [consoleOpen, setConsoleOpen] = useState(() => window.localStorage.getItem('ofl-console-open') !== '0');
  const consoleRef = useRef<HTMLPreElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [fileInfo, setFileInfo] = useState<FileInfo | null>(null);
  const [recent, setRecent] = useState<string[]>(recentFiles);
  const [now, setNow] = useState(Date.now());

  const patch = (changes: Partial<OperationForm>) => setForm(current => ({ ...current, ...changes }));
  function appendCommandLog(label: string, command: string) {
    if (!command) return;
    setCommandLog(current => [...current.slice(-29), { at: new Date().toLocaleTimeString(), label, command }]);
  }
  const args = useMemo(() => buildOpenFpgaArgs(form), [form]);
  const commandPreview = useMemo(() => quoteCommand(health?.resolvedExecutable ?? 'openFPGALoader', args), [health?.resolvedExecutable, args]);
  const selectedJob = jobs.find(job => job.id === selectedJobId) ?? jobs[0];
  const runningJob = jobs.find(job => job.status === 'running' || job.status === 'queued');

  async function refreshHealth() {
    try {
      const next = await api<HealthResponse>('/api/health');
      setHealth(next);
      setHealthError('');
      if (!executableInput) setExecutableInput(next.executablePath);
    } catch (error) {
      setHealthError(error instanceof Error ? error.message : String(error));
    }
  }

  async function refreshJobs() {
    try { setJobs(await api<JobSummary[]>('/api/jobs')); } catch { /* keep the UI usable while the server starts */ }
  }

  useEffect(() => { refreshHealth(); refreshJobs(); const timer = window.setInterval(refreshJobs, 2500); return () => window.clearInterval(timer); }, []);

  useEffect(() => {
    const jobId = selectedJob?.id;
    if (!jobId) { setEvents([]); return; }
    setEvents([]);
    const source = new EventSource(`/api/jobs/${jobId}/events`);
    const append = (event: MessageEvent) => {
      const parsed = JSON.parse(event.data) as JobEvent;
      setEvents(current => [...current.slice(-1200), parsed]);
    };
    for (const type of ['stdout', 'stderr', 'status', 'error', 'meta']) source.addEventListener(type, append as EventListener);
    source.onerror = () => undefined;
    return () => source.close();
  }, [selectedJob?.id]);

  useEffect(() => { consoleRef.current?.scrollTo({ top: consoleRef.current.scrollHeight }); }, [events]);
  useEffect(() => { window.localStorage.setItem('ofl-console-open', consoleOpen ? '1' : '0'); }, [consoleOpen]);
  useEffect(() => { window.localStorage.setItem(formKey, JSON.stringify(form)); }, [form]);
  // Board and cable names for the suggestions of the Target fields, asked once the engine is there.
  useEffect(() => {
    if (!health?.available) return;
    for (const kind of ['boards', 'cables'] as CatalogKind[]) {
      api<{ output: string }>(`/api/catalog/${kind}`)
        .then(result => setCatalogs(current => current[kind]?.output ? current : { ...current, [kind]: { output: result.output, loading: false } }))
        .catch(() => undefined);
    }
  }, [health?.available]);
  const boardNames = useMemo(() => catalogNames(catalogs.boards?.output ?? ''), [catalogs.boards?.output]);
  const cableNames = useMemo(() => catalogNames(catalogs.cables?.output ?? ''), [catalogs.cables?.output]);
  const shownCatalog = useMemo(() => {
    const output = catalogs[catalogKind]?.output ?? '';
    const words = catalogFilter.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return output;
    const lines = output.split(/\r?\n/);
    const kept = lines.slice(1).filter(line => words.every(word => line.toLowerCase().includes(word)));
    return [lines[0], ...kept].join('\n') + `\n\n${kept.length} of ${Math.max(lines.filter(Boolean).length - 1, 0)} lines match`;
  }, [catalogFilter, catalogKind, catalogs]);
  useEffect(() => { window.localStorage.setItem('ofl-jobs-panel-width', String(jobsPanelWidth)); }, [jobsPanelWidth]);
  // A page starts at its top, not where the last one was left.
  useEffect(() => { contentRef.current?.scrollTo({ top: 0 }); }, [activeTab]);
  // Whether the bitstream exists, asked a moment after typing stops.
  useEffect(() => {
    const wanted = form.bitstream.trim();
    if (!wanted) { setFileInfo(null); return; }
    const timer = window.setTimeout(() => {
      api<FileInfo>(`/api/file?path=${encodeURIComponent(wanted)}`).then(setFileInfo).catch(() => setFileInfo(null));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [form.bitstream]);
  useEffect(() => { if (!runningJob) return; const timer = window.setInterval(() => setNow(Date.now()), 500); return () => window.clearInterval(timer); }, [runningJob?.id]);

  // What Run would do, and what stops it.
  const diagnosticsOn = [form.detect && 'detect FPGA', form.scanUsb && 'scan USB', form.readDna && 'read DNA', form.readXadc && 'read XADC',
    form.readRegister.trim() && 'read status register', form.xvc && 'XVC server'].filter(Boolean) as string[];
  const blockers: string[] = [];
  const warnings: string[] = [];
  if (!health?.available) blockers.push('openFPGALoader was not found: set it in Settings.');
  if (diagnosticsOn.length === 0) {
    if (form.programMode === 'dump-flash') {
      if (!form.bitstream.trim()) blockers.push('Name the file the flash is read into.');
      else if (fileInfo?.exists) warnings.push('The output file exists and will be overwritten.');
    } else if (!form.bitstream.trim()) {
      if (form.programMode !== 'auto') blockers.push('Choose a bitstream.');
    } else if (fileInfo && !fileInfo.exists) blockers.push(fileInfo.directory ? `${fileInfo.path} is a folder, not a file.` : `There is no file at ${fileInfo.path}.`);
  } else warnings.push(`Diagnostics are switched on (${diagnosticsOn.join(', ')}): Run does those, not the ${runLabels[form.programMode].toLowerCase()}.`);
  if (form.board && boardNames.length > 0 && !boardNames.includes(form.board)) blockers.push(`"${form.board}" is not a board this openFPGALoader knows.`);
  if (form.cable && cableNames.length > 0 && !cableNames.includes(form.cable)) blockers.push(`"${form.cable}" is not a cable this openFPGALoader knows.`);
  if (!form.board && !form.cable && diagnosticsOn.length === 0) warnings.push('No board or cable chosen: openFPGALoader uses its default cable. Find connected can fill it in.');
  const image = form.programMode !== 'dump-flash' && fileInfo?.exists ? fileInfo.image : undefined;
  const chipsFound = Object.values(fpgaDetections).flatMap(result => result.devices);
  const fit = image && image.format !== 'not recognised' ? compareWithChip(image, chipsFound) : undefined;
  if (diagnosticsOn.length === 0 && fit?.fits === false) blockers.push(fit.text);
  const persistent = (diagnosticsOn.length === 0 && form.programMode === 'write-flash') || form.bulkErase || form.unprotectFlash || Boolean(form.protectFlash.trim());
  const runLabel = diagnosticsOn.length ? 'Run diagnostics' : runLabels[form.programMode];

  async function runFromForm() {
    if (blockers.length) { setNotice(blockers[0]); return; }
    if (persistent && !await askSure(`This writes the board's non-volatile memory; it stays after power-off.\n\n${commandPreview}\n\nContinue?`, 'Write', true)) return;
    if (form.bitstream.trim() && form.programMode !== 'dump-flash') {
      const next = [form.bitstream.trim(), ...recent.filter(item => item !== form.bitstream.trim())].slice(0, 8);
      setRecent(next);
      window.localStorage.setItem(recentKey, JSON.stringify(next));
    }
    setConsoleOpen(true);
    startJob();
  }
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); runFromForm(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // The status register, from "Why did it not start?" or from the loader itself after a failed load.
  const jobText = useMemo(() => events.filter(event => event.type === 'stdout' || event.type === 'stderr').map(event => event.data).join(''), [events]);
  const status = /CRC Error/.test(jobText) ? statusWord(jobText) : null;
  const diagnosis = status === null ? undefined : diagnose(status);

  // The outcome of the job in view, in one line.
  const lastLine = [...events].reverse().map(event => event.type === 'stdout' || event.type === 'stderr' || event.type === 'error'
    ? event.data.replace(/\r/g, '\n').split('\n').map(line => line.trim()).filter(Boolean).pop() ?? '' : '').find(Boolean) ?? '';
  const seconds = (job: JobSummary) => ((job.endedAt ? Date.parse(job.endedAt) : now) - Date.parse(job.startedAt ?? job.createdAt)) / 1000;
  useEffect(() => { window.localStorage.setItem('ofl-command-log-width', String(commandLogWidth)); }, [commandLogWidth]);

  async function startJob(overrides: Partial<OperationForm> = {}) {
    setNotice('');
    try {
      const job = await api<JobSummary>('/api/jobs', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ form: { ...form, ...overrides } })
      });
      appendCommandLog('operation', formatCommand(job.command));
      setSelectedJobId(job.id);
      await refreshJobs();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  }

  async function startUtility(utility: 'help' | 'version') {
    setNotice('');
    try {
      const job = await api<JobSummary>('/api/jobs', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ utility })
      });
      appendCommandLog(`utility ${utility}`, formatCommand(job.command));
      setSelectedJobId(job.id);
      setConsoleOpen(true);
      await refreshJobs();
    } catch (error) { setNotice(error instanceof Error ? error.message : String(error)); }
  }

  async function stopSelectedJob() {
    const target = runningJob ?? selectedJob;
    if (!target) return;
    await api(`/api/jobs/${target.id}/stop`, { method: 'POST' }).catch(() => undefined);
    refreshJobs();
  }

  async function saveExecutable() {
    try {
      await api('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ executablePath: executableInput }) });
      setNotice('Executable configuration saved.');
      await refreshHealth();
    } catch (error) { setNotice(error instanceof Error ? error.message : String(error)); }
  }

  async function uploadFile(file: File, target: 'bitstream' | 'secondaryBitstream' | 'mcufw' | 'userFlash' | 'probeFirmware' | 'bridge') {
    const body = new FormData();
    body.append('file', file);
    const uploaded = await api<{ path: string }>('/api/upload', { method: 'POST', body });
    patch({ [target]: uploaded.path } as Partial<OperationForm>);
    setNotice(`${file.name} uploaded and selected.`);
  }

  async function browseFile(target?: Parameters<typeof uploadFile>[1]) {
    const browseKey = target ?? 'executable';
    setBrowsingTarget(browseKey);
    setNotice('');
    try {
      // Read flash writes its output file: a Save dialog, where a new name may be typed
      const save = target === 'bitstream' && form.programMode === 'dump-flash';
      const current = target ? String(form[target] ?? '') : executableInput;
      const selected = await api<{ path?: string; cancelled?: boolean }>('/api/browse', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ save, name: current })
      });
      if (selected.path) {
        if (target) patch({ [target]: selected.path } as Partial<OperationForm>);
        else setExecutableInput(selected.path);
        setNotice(`Selected ${selected.path}`);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setBrowsingTarget(null);
    }
  }

  // Called as a function, not as <FileInput />: a component made inside App would be a new type
  // on every render, and React would rebuild the input (and drop the focus) on every keystroke.
  function FileInput({ value, target, label, hint, list, bad }: { value: string; target: Parameters<typeof uploadFile>[1]; label: string; hint?: string; list?: string; bad?: boolean }) {
    return <div key={target} className={bad ? 'field wide bad' : 'field wide'}>
      <span>{label}</span>
      <div className="file-row">
        <input aria-label={label} value={value} spellCheck={false} list={list} placeholder="Path to a file: type it, Browse, or Upload" onChange={event => patch({ [target]: event.target.value } as Partial<OperationForm>)} />
        <button type="button" className="button ghost file-button" disabled={browsingTarget === target} onClick={() => browseFile(target)}>{browsingTarget === target ? 'Browsing…' : 'Browse'}</button>
        <label className="button ghost file-button">Upload<input type="file" onChange={event => { const file = event.target.files?.[0]; if (file) uploadFile(file, target).catch(error => setNotice(String(error))); event.currentTarget.value = ''; }} /></label>
      </div>
      {hint && <small>{hint}</small>}
    </div>;
  }

  async function scanProgrammers() {
    setProgrammerScanning(true);
    setNotice('');
    try {
      const result = await api<ProgrammerScanResponse>('/api/programmers/scan', { method: 'POST' });
      setProgrammerScan(result);
      appendCommandLog('programmer scan', formatCommand(result.scanCommand));
      appendCommandLog('cable catalog', formatCommand(result.cablesCommand));
      const defaults: Record<string, string> = {};
      for (const programmer of result.programmers) {
        const key = programmerKey(programmer);
        const guess = programmer.matchingCables.includes(form.cable) ? form.cable : likelyCable(programmer);
        if (guess) defaults[key] = guess;
      }
      setProgrammerCableChoices(current => ({ ...defaults, ...current }));
      setNotice(result.programmers.length === 0 ? 'No USB programmers were detected.' : `Detected ${result.programmers.length} USB programmer device${result.programmers.length === 1 ? '' : 's'}; reading their JTAG chains…`);
      if (result.programmers.length && health?.available) await detectAndFill(result.programmers, { ...defaults, ...programmerCableChoices });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setProgrammerScanning(false);
    }
  }

  /**
   * Ask every programmer with a likely cable which FPGA it sees (openFPGALoader --detect: a JTAG IDCODE scan,
   * nothing is written), then fill the form when one programmer answers: cable or board, serial, chain index.
   */
  async function detectAndFill(programmers: ScannedProgrammer[], cables: Record<string, string>) {
    const detections: Record<string, ProgrammerDetectResponse> = {};
    for (const programmer of programmers) {
      const key = programmerKey(programmer);
      const cable = cables[key];
      if (!cable) continue;
      const result = await runDetect(programmer, cable);
      if (result) detections[key] = result;
    }
    let boardsOutput = catalogs.boards?.output ?? '';
    if (!boardsOutput) {
      try { boardsOutput = (await api<{ output: string }>('/api/catalog/boards')).output; } catch { /* boards stay unknown */ }
      if (boardsOutput) setCatalogs(current => ({ ...current, boards: { output: boardsOutput, loading: false } }));
    }
    const plan = planAutofill(programmers, cables, detections, parseBoardList(boardsOutput));
    setDetectedBoards(plan.boardsByProgrammer);
    if (plan.patch) patch(plan.patch);
    setNotice(plan.message);
  }

  function boardChoices(programmer: ScannedProgrammer): string[] {
    const detected = detectedBoards[programmerKey(programmer)];
    if (detected && detected.length) return detected;
    const maker = `${programmer.manufacturer} ${programmer.product}`;
    const stems = makerBoards.filter(([who]) => who.test(maker)).map(([, stem]) => stem);
    return boardNames.filter(name => stems.some(stem => stem.test(name))).slice(0, 12);
  }

  function cableChoiceFor(programmer: ScannedProgrammer): string {
    return programmerCableChoices[programmerKey(programmer)] ?? '';
  }

  function selectProgrammer(programmer: ScannedProgrammer) {
    const cable = cableChoiceFor(programmer);
    if (!cable) {
      setNotice('Choose a cable profile for the programmer first.');
      return;
    }
    const useSerial = usableSerial(programmer.serial);
    patch({
      cable,
      usbSerialNum: useSerial ? programmer.serial : '',
      busdevNum: useSerial ? '' : busdevSelector(programmer)
    });
    setNotice(`Using ${programmer.manufacturer ? `${programmer.manufacturer} ` : ''}${programmer.product || programmer.vidPid} as ${cable}.`);
  }

  async function detectFpgaChain(programmer: ScannedProgrammer) {
    const cable = cableChoiceFor(programmer);
    const key = programmerKey(programmer);
    if (!cable) {
      setNotice('Choose a cable profile for the programmer first.');
      return;
    }
    setNotice('');
    const result = await runDetect(programmer, cable);
    if (result && result.code !== 0) setNotice(result.errorOutput.trim() || result.output.trim() || 'FPGA detection failed.');
  }

  /** openFPGALoader --detect on one programmer; the result is kept for its card. */
  async function runDetect(programmer: ScannedProgrammer, cable: string): Promise<ProgrammerDetectResponse | undefined> {
    const key = programmerKey(programmer);
    const useSerial = usableSerial(programmer.serial);
    setDetectingProgrammers(current => ({ ...current, [key]: true }));
    try {
      const result = await api<ProgrammerDetectResponse>('/api/programmers/detect', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cable,
          usbSerialNum: useSerial ? programmer.serial : '',
          busdevNum: useSerial ? '' : busdevSelector(programmer)
        })
      });
      appendCommandLog('FPGA detect', formatCommand(result.command));
      setFpgaDetections(current => ({ ...current, [key]: result }));
      return result;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
      return undefined;
    } finally {
      setDetectingProgrammers(current => ({ ...current, [key]: false }));
    }
  }

  async function loadCatalog(kind: CatalogKind) {
    setCatalogKind(kind);
    setCatalogs(current => ({ ...current, [kind]: { output: current[kind]?.output ?? '', loading: true } }));
    try {
      const result = await api<{ output: string }>(`/api/catalog/${kind}`);
      setCatalogs(current => ({ ...current, [kind]: { output: result.output, loading: false } }));
    } catch (error) {
      setCatalogs(current => ({ ...current, [kind]: { output: '', loading: false, error: error instanceof Error ? error.message : String(error) } }));
    }
  }

  const outputText = joinLines(events.map(event => {
    const prefix = event.type === 'stderr' || event.type === 'error' ? '!' : event.type === 'status' ? '◆' : event.type === 'meta' ? '$' : ' ';
    return `${prefix} ${event.data.replace(/\r/g, '')}`;
  }));

  const modeCards: Array<{ id: ProgramMode; title: string; text: string }> = [
    { id: 'write-sram', title: 'Load into SRAM', text: 'Runs at once; gone after power-off' },
    { id: 'write-flash', title: 'Write to flash', text: 'Stays after power-off; slower' },
    { id: 'dump-flash', title: 'Read flash', text: 'Save the flash contents to a file' },
    { id: 'auto', title: 'Automatic', text: 'openFPGALoader picks from the file' }
  ];

  function renderDetectedFpga(programmer: ScannedProgrammer) {
    const key = programmerKey(programmer);
    const detection = fpgaDetections[key];
    if (!detection) return null;
    if (detection.devices.length === 0) return <div className="detect-empty">No FPGA detected in the JTAG chain.</div>;
    return <div className="detected-list">
      {detection.devices.map(device => <div key={`${key}-${device.index}`} className="detected-device">
        <strong>{formatDetectedDevice(device)}</strong>
        <span>index {device.index} · idcode {device.idcode} · irlength {device.irlength}</span>
      </div>)}
    </div>;
  }

  function renderProgrammer(programmer: ScannedProgrammer) {
    const key = programmerKey(programmer);
    const cableChoice = cableChoiceFor(programmer);
    const detection = fpgaDetections[key];
    const onThis = usableSerial(programmer.serial) ? form.usbSerialNum === programmer.serial : form.busdevNum === busdevSelector(programmer);
    const selected = onThis && ((cableChoice !== '' && form.cable === cableChoice) || (form.board !== '' && !form.cable));
    return <article key={key} className={selected ? 'programmer-card selected' : 'programmer-card'} onContextMenu={event => openMenu(event, [
      programmer.product || programmer.vidPid,
      { label: selected ? 'In use' : 'Use this programmer', off: !cableChoice || selected, run: () => selectProgrammer(programmer) },
      { label: 'Detect FPGAs', off: !cableChoice || detectingProgrammers[key] || !health?.available, run: () => detectFpgaChain(programmer) },
      { label: 'Look for programmers again', off: programmerScanning || !health?.available, run: scanProgrammers },
      null,
      copyItem('Copy serial number', usableSerial(programmer.serial) ? programmer.serial : ''),
      copyItem('Copy bus/device', busdevSelector(programmer) || ''),
      copyItem('Copy VID:PID', programmer.vidPid),
    ])}>
      <div className="programmer-heading">
        <strong>{programmer.product || 'Unknown USB programmer'}</strong>
        <span title={`Probe type: ${programmer.probeType || 'unknown'}`}>{[programmer.manufacturer, programmer.vidPid, `USB ${busdevSelector(programmer) || '?'}`, usableSerial(programmer.serial) ? programmer.serial : 'no serial'].filter(Boolean).join(' · ')}</span>
      </div>
      {programmer.openError && <div className="programmer-error">Open failed: {programmer.openError}</div>}
      {programmer.matchingCables.length === 0 ? <div className="programmer-other">No cable profile in openFPGALoader: a probe for other tools (OpenOCD, vendor software).</div> : <>
      {boardChoices(programmer).length > 0 && <div className="board-choices"><span>{detectedBoards[key]?.length ? 'Boards with the detected FPGA:' : 'Board on this probe?'}</span>
        {boardChoices(programmer).map(board => <button key={board} className={form.board === board ? 'chip active' : 'chip'} onClick={() => {
          const useSerial = usableSerial(programmer.serial);
          patch({ board, cable: '', usbSerialNum: useSerial ? programmer.serial : '', busdevNum: useSerial ? '' : busdevSelector(programmer) });
          setNotice(`Using board ${board} on ${programmer.manufacturer || programmer.vidPid} ${useSerial ? programmer.serial : busdevSelector(programmer)}.`);
        }}>{board}</button>)}</div>}
      <div className="button-row">
        <select className="cable-picker" aria-label="Cable profile" title="Cable profile" value={cableChoice} onChange={event => setProgrammerCableChoices(current => ({ ...current, [key]: event.target.value }))}>
          <option value="">Choose cable profile…</option>
          {programmer.matchingCables.map(cable => <option key={cable} value={cable}>{cable}</option>)}
        </select>
        <button className="button primary compact" disabled={!cableChoice || selected} onClick={() => selectProgrammer(programmer)}>{selected ? 'In use' : 'Use'}</button>
        <button className="button ghost compact" disabled={!cableChoice || detectingProgrammers[key] || !health?.available} onClick={() => detectFpgaChain(programmer)}>{detectingProgrammers[key] ? 'Detecting…' : 'Detect FPGA'}</button>
      </div>
      {detection && detection.code === 0 && renderDetectedFpga(programmer)}
      {detection && detection.code !== 0 && <div className="programmer-error">Detection failed with exit code {detection.code}. Details are in the command output.</div>}
      </>}
    </article>;
  }

  return <div className={embedded ? 'app-shell embedded' : 'app-shell'}>
    <datalist id="ofl-boards">{boardNames.map(name => <option key={name} value={name} />)}</datalist>
    <datalist id="ofl-cables">{cableNames.map(name => <option key={name} value={name} />)}</datalist>
    <datalist id="ofl-recent">{recent.map(name => <option key={name} value={name} />)}</datalist>
    <SideRail storageKey="openfpgaloader-rail" active={activeTab} onSelect={id => setActiveTab(id as Tab)} items={tabs.map(tab => {
      const changed = changedOptions(form, pageOptions[tab.id]);
      return { ...tab, badge: changed, title: `${tab.label}: ${tab.detail}${changed ? `. ${changed} option${changed === 1 ? '' : 's'} changed here: ${changed === 1 ? 'it is' : 'they are'} in the command` : ''}` };
    })} />
    <div className="app-page">
    <header className="topbar">
      {!embedded && <strong className="brand">openFPGALoader</strong>}
      <strong className="page-name">{tabs.find(tab => tab.id === activeTab)?.label}</strong>
      <button className={health?.available ? 'health online' : 'health offline'} title={`${health?.version || healthError || 'openFPGALoader was not found'}\n${health?.resolvedExecutable ?? 'Set its path in Settings'}`} onClick={() => setActiveTab('settings')}>
        <i />{health?.available ? (health.version ?? '').replace(/^openFPGALoader\s*/i, '') || 'ready' : 'not found'}</button>
      <div className="top-actions">
        <button className="button ghost" onClick={async () => { if (await askSure('Clear every field of the form, on every page?', 'Clear')) setForm(defaultOperationForm); }}>Clear form</button>
        {runningJob && <button className="button danger" onClick={stopSelectedJob}>Stop</button>}
        <button className={persistent ? 'button primary persistent' : 'button primary'} disabled={blockers.length > 0 || Boolean(runningJob)}
          title={blockers[0] ?? `${commandPreview}  (Ctrl+Enter)`} onClick={runFromForm}>{runningJob ? 'Running…' : runLabel}</button>
      </div>
    </header>

    <main>
      <div className="status-line" role="status">
        {selectedJob && <span className={`result result-${selectedJob.status}`} title={lastLine}>
          <strong>{selectedJob.status === 'running' || selectedJob.status === 'queued' ? `Running for ${seconds(selectedJob).toFixed(0)} s`
            : selectedJob.status === 'succeeded' ? `Done in ${seconds(selectedJob).toFixed(1)} s`
            : selectedJob.status === 'stopped' ? 'Stopped' : `Failed${selectedJob.exitCode != null ? ` (exit code ${selectedJob.exitCode})` : ''}`}</strong>
          <span>{lastLine}</span>
        </span>}
        {blockers.map(text => <span key={text} className="readiness-item blocker">{text}</span>)}
        {warnings.map(text => <span key={text} className="readiness-item">{text}</span>)}
        {notice && <button className="notice" title="Click to dismiss" onClick={() => setNotice('')}>{notice}</button>}
        {!selectedJob && !notice && blockers.length + warnings.length === 0 && <span className="ready">Ready: {runLabel.toLowerCase()}</span>}
      </div>

      <div className={activeTab === 'catalogs' ? 'content fill' : 'content'} ref={contentRef}>
        {activeTab === 'program' && <>
          <Card title="Programmer" eyebrow="1 · what is connected" actions={<button className="button ghost" title="Lists the USB programmers and reads their JTAG chains; nothing is written" disabled={programmerScanning || !health?.available} onClick={scanProgrammers}>{programmerScanning ? 'Looking…' : 'Find connected'}</button>}>
            <div className="selection-summary">{form.board ? <>Board <b>{form.board}</b>{form.cable && <> with cable <b>{form.cable}</b></>}</> : form.cable ? <>Cable <b>{form.cable}</b></> : 'Nothing chosen yet.'}
              {(form.usbSerialNum || form.busdevNum) && <> · USB {form.usbSerialNum ? <>serial <b>{form.usbSerialNum}</b></> : <>bus:device <b>{form.busdevNum}</b></>}
                <button className="link" onClick={() => patch({ usbSerialNum: '', busdevNum: '' })}>any</button></>}</div>
            <div className="form-grid two">
              <TextField label="Board" value={form.board} onChange={board => patch({ board })} placeholder="type to search, e.g. basys3" list="ofl-boards"
                hint={`A board name sets its cable and FPGA.${boardNames.length ? ` ${boardNames.length} boards known.` : ''}`} />
              <TextField label="Cable" value={form.cable} onChange={cable => patch({ cable })} placeholder="only for a bare probe, e.g. ft2232" list="ofl-cables"
                hint={`Needed only without a board, or to override its cable.${cableNames.length ? ` ${cableNames.length} cables known.` : ''}`} />
            </div>
            {programmerScan && programmerScan.programmers.length === 0 && <div className="empty-inline">No USB programmer found. Check the cable and the USB permissions (udev rules).</div>}
            {programmerScan && programmerScan.programmers.length > 0 && <div className="programmer-grid">{[...programmerScan.programmers].sort((a, b) => Number(b.matchingCables.length > 0) - Number(a.matchingCables.length > 0)).map(renderProgrammer)}</div>}
          </Card>
          <Card title="Bitstream" eyebrow={form.programMode === 'dump-flash' ? '2 · where the flash is read to' : '2 · what to load'}>
            {FileInput({ value: form.bitstream, target: "bitstream", list: "ofl-recent", label: form.programMode === 'dump-flash' ? 'Output file' : 'Bitstream file', bad: Boolean(form.bitstream.trim() && fileInfo && !fileInfo.exists && form.programMode !== 'dump-flash'), hint: !form.bitstream.trim() ? (recent.length ? 'Recently loaded files are offered while typing.' : '.bit, .bin, .fs, .svf, .jed, .mcs …')
                : fileInfo?.exists ? `${describeSize(fileInfo.size ?? 0)}, changed ${new Date(fileInfo.modified ?? '').toLocaleString()}`
                : fileInfo ? (form.programMode === 'dump-flash' ? 'A new file will be written.' : 'No such file.') : '' })}
            {image && <dl className="image-info" aria-label="What the image says">
              <dt>Format</dt><dd>{image.format}{image.compressed ? ', compressed' : ''}</dd>
              {image.part && <><dt>Built for</dt><dd><b>{image.part}</b></dd></>}
              {image.design && <><dt>Design</dt><dd>{image.design}</dd></>}
              {image.built && <><dt>Built on</dt><dd>{image.built}</dd></>}
              {image.idcode !== undefined && <><dt>IDCODE</dt><dd><code>0x{image.idcode.toString(16).padStart(8, '0')}</code></dd></>}
              {image.encrypted && <><dt>Encrypted</dt><dd>Yes: the chip needs the matching key. For 7-series this hides nothing from someone who can reach its configuration port.</dd></>}
              {fit && <><dt>Fits the board</dt><dd className={fit.fits === false ? 'image-wrong' : fit.fits ? 'image-right' : ''}>{fit.text}</dd></>}
              {image.notes.map(note => <Fragment key={note}><dt /><dd>{note}</dd></Fragment>)}
              {fileInfo?.sha256 && <><dt>SHA-256</dt><dd className="cut" title={fileInfo.sha256}><code>{fileInfo.sha256}</code></dd></>}
            </dl>}
            <details className="more">
              <summary>More file options{changedOptions(form, fileOptions) > 0 && <i className="badge">{changedOptions(form, fileOptions)}</i>}</summary>
              <div className="form-grid two">
                {FileInput({ value: form.secondaryBitstream, target: "secondaryBitstream", label: "Secondary bitstream", hint: "For supported Xilinx UltraScale boards." })}
                <TextField label="File type" value={form.fileType} onChange={fileType => patch({ fileType })} placeholder="from the extension" hint="bit, bin, mcs, svf, …" />
                <TextField label="FPGA part" value={form.fpgaPart} onChange={fpgaPart => patch({ fpgaPart })} placeholder="from the board, e.g. xc7a35tcpg236" />
              </div>
            </details>
          </Card>
          <Card title="Operation" eyebrow="3 · what to do">
            <div className="mode-grid">{modeCards.map(mode => <button key={mode.id} className={form.programMode === mode.id ? 'mode-card selected' : 'mode-card'} onClick={() => patch({ programMode: mode.id })}>
              <strong>{mode.title}</strong><span>{mode.text}</span>
            </button>)}</div>
            <div className="toggle-grid">
              <Toggle label="Verify write" checked={form.verify} onChange={verify => patch({ verify })} hint="SPI flash verification" />
              <Toggle label="Reset after operation" checked={form.reset} onChange={reset => patch({ reset })} />
            </div>
            <details className="more">
              <summary>More target options{changedOptions(form, targetOptions) > 0 && <i className="badge">{changedOptions(form, targetOptions)}</i>}</summary>
              <div className="form-grid two">
                <TextField label="Device" value={form.device} onChange={device => patch({ device })} placeholder="serial port, e.g. /dev/ttyUSB0" />
                <TextField label="JTAG frequency" value={form.freq} onChange={freq => patch({ freq })} placeholder="default, e.g. 6M" />
                <TextField label="Chain index" value={form.indexChain} onChange={indexChain => patch({ indexChain })} placeholder="first FPGA" />
                <TextField label="Memory offset" value={form.offset} onChange={offset => patch({ offset })} placeholder="0" />
              </div>
            </details>
          </Card>
        </>}

        {activeTab === 'hardware' && <>
          <Card title="Probe selector" eyebrow="which USB probe">
            <div className="form-grid three">
              <TextField label="Vendor ID" value={form.vid} onChange={vid => patch({ vid })} placeholder="0x0403" />
              <TextField label="Product ID" value={form.pid} onChange={pid => patch({ pid })} placeholder="0x6010" />
              <TextField label="Cable index" value={form.cableIndex} onChange={cableIndex => patch({ cableIndex })} />
              <TextField label="Bus/device" value={form.busdevNum} onChange={busdevNum => patch({ busdevNum })} placeholder="1:23" />
              <TextField label="USB serial" value={form.usbSerialNum} onChange={usbSerialNum => patch({ usbSerialNum })} />
              <TextField label="FTDI serial (deprecated)" value={form.ftdiSerial} onChange={ftdiSerial => patch({ ftdiSerial })} />
              <TextField label="FTDI channel" value={form.ftdiChannel} onChange={ftdiChannel => patch({ ftdiChannel })} placeholder="0-3" />
              <TextField label="Status GPIO pin" value={form.statusPin} onChange={statusPin => patch({ statusPin })} placeholder="4-15" />
            </div>
          </Card>
          <Card title="Transport" eyebrow="how it is reached">
            <div className="toggle-grid">
              <Toggle label="DFU mode" checked={form.dfu} onChange={dfu => patch({ dfu })} />
              <Toggle label="SPI mode" checked={form.spi} onChange={spi => patch({ spi })} hint="FTDI serial mode only" />
              <Toggle label="Invert read edge" checked={form.invertReadEdge} onChange={invertReadEdge => patch({ invertReadEdge })} />
            </div>
            <div className="form-grid three">
              <TextField label="DFU altsetting" value={form.altsetting} onChange={altsetting => patch({ altsetting })} />
              <TextField label="IP address" value={form.ip} onChange={ip => patch({ ip })} placeholder="127.0.0.1" hint="XVC or remote bitbang" />
              <TextField label="Port" value={form.port} onChange={port => patch({ port })} placeholder="3721" />
              <TextField label="Pin mapping" value={form.pins} onChange={pins => patch({ pins })} placeholder="TDI:TDO:TCK:TMS" wide hint="Or MOSI:MISO:SCK:CS[:HOLDN:WPN] in SPI mode" />
            </div>
          </Card>
          <Card title="Probe firmware and chain" eyebrow="advanced JTAG">
            <div className="form-grid two">
              {FileInput({ value: form.bridge, target: "bridge", label: "spiOverJtag bridge bitstream", hint: "Overrides automatic bridge model detection." })}
              {FileInput({ value: form.probeFirmware, target: "probeFirmware", label: "Probe firmware", hint: "usbBlasterII / xilinxPlatformCableUsb" })}
            </div>
            <div className="toggle-grid">
              <Toggle label="Skip probe firmware upload" checked={form.skipProbeFirmwareUpload} onChange={skipProbeFirmwareUpload => patch({ skipProbeFirmwareUpload })} />
              <Toggle label="XPCU direct XP2 firmware" checked={form.xpcuDirectXp2Firmware} onChange={xpcuDirectXp2Firmware => patch({ xpcuDirectXp2Firmware })} />
            </div>
            <Field label="Additional non-FPGA JTAG devices" hint="One per line: hex_idcode,irlen,name" wide>
              <textarea value={form.miscDevices.join('\n')} rows={2} onChange={event => patch({ miscDevices: event.target.value.split('\n').map(line => line.trim()).filter(Boolean) })} placeholder="0x12345678,5,unknown-device" />
            </Field>
          </Card>
        </>}

        {activeTab === 'flash' && <>
          <Card title="Flash geometry" eyebrow="which memory">
            <div className="form-grid three">
              <SelectField label="Target flash" value={form.targetFlash} onChange={targetFlash => patch({ targetFlash: targetFlash as OperationForm['targetFlash'] })} options={[['primary', 'Primary'], ['secondary', 'Secondary'], ['both', 'Both']]} />
              <SelectField label="Dump format" value={form.dumpFormat} onChange={dumpFormat => patch({ dumpFormat: dumpFormat as OperationForm['dumpFormat'] })} options={[['mcs', 'Intel HEX (.mcs)'], ['bin', 'Raw binary (.bin)']]} />
              <SelectField label="Quad mode" value={form.quadMode} onChange={quadMode => patch({ quadMode: quadMode as OperationForm['quadMode'] })} options={[['', 'Do not change'], ['enable', 'Enable quad'], ['disable', 'Disable quad']]} />
              <TextField label="External flash type" value={form.externalFlashType} onChange={externalFlashType => patch({ externalFlashType })} placeholder="0x202013 or M25P40" />
              <TextField label="Flash sector" value={form.flashSector} onChange={flashSector => patch({ flashSector })} hint="Lattice and Altera MAX10" />
              <TextField label="Read size" value={form.fileSize} onChange={fileSize => patch({ fileSize })} placeholder="0 = to end" />
            </div>
            <div className="toggle-grid">
              <Toggle label="Use external flash" checked={form.externalFlash} onChange={externalFlash => patch({ externalFlash })} />
              <Toggle label="Detect external flash" checked={form.detectExternalFlash} onChange={detectExternalFlash => patch({ detectExternalFlash })} />
              <Toggle label="Skip bridge loading" checked={form.skipLoadBridge} onChange={skipLoadBridge => patch({ skipLoadBridge })} />
              <Toggle label="Skip flash reset" checked={form.skipReset} onChange={skipReset => patch({ skipReset })} />
            </div>
          </Card>
          <Card title="Protection and erase" eyebrow="changes the memory for good">
            <div className="form-grid two">
              <TextField label="Protect area" value={form.protectFlash} onChange={protectFlash => patch({ protectFlash })} placeholder="Area value / bitmask" />
              <div className="toggle-column">
                <Toggle label="Unprotect flash blocks" checked={form.unprotectFlash} onChange={unprotectFlash => patch({ unprotectFlash })} />
                <Toggle label="Bulk erase flash" checked={form.bulkErase} onChange={bulkErase => patch({ bulkErase })} />
              </div>
            </div>
            <div className="inline-warning">Bulk erase, protection changes, and flash writes modify persistent device memory. Review the generated command before running.</div>
          </Card>
        </>}

        {activeTab === 'diagnostics' && <>
          <Card title="One-click diagnostics" eyebrow="runs at once" wide>
            <div className="preset-grid">
              <button onClick={() => startJob({ scanUsb: true, bitstream: '', detect: false })}><strong>Scan USB</strong><span>List connected probes</span></button>
              <button onClick={() => startJob({ detect: true, bitstream: '', scanUsb: false })}><strong>Detect FPGA</strong><span>Scan the JTAG chain</span></button>
              <button onClick={() => startJob({ detect: true, programMode: 'write-flash', bitstream: '', scanUsb: false })}><strong>Detect flash</strong><span>Identify connected memory</span></button>
              <button onClick={() => { setConsoleOpen(true); startJob({ readRegister: 'STAT', bitstream: '', detect: false, scanUsb: false, readDna: false, readXadc: false }); }}><strong>Why did it not start?</strong><span>Xilinx 7-series: explains why DONE is low</span></button>
            </div>
          </Card>
          {diagnosis && <Card title={diagnosis.headline} eyebrow="start-up of the job in view" wide><ul className="diagnosis">{diagnosis.points.map(point => <li key={point}>{point}</li>)}</ul></Card>}
          <Card title="Connected programmers" eyebrow="on USB" actions={<button className="button ghost" disabled={programmerScanning || !health?.available} onClick={scanProgrammers}>{programmerScanning ? 'Scanning…' : 'Scan USB programmers'}</button>}>
            {programmerScan?.programmers.some(programmer => programmer.openError) && <div className="scan-warning">Some USB devices could not be opened. They are shown for inventory, but may need a different driver or permissions before use.</div>}
            {!programmerScan && <div className="empty-state">Scan USB to list connected programmer devices. Select a cable profile, choose Use, then Detect FPGA.</div>}
            {programmerScan && programmerScan.programmers.length === 0 && <div className="empty-state">No USB programmer devices were reported by openFPGALoader.</div>}
            {programmerScan && programmerScan.programmers.length > 0 && <div className="programmer-grid">{[...programmerScan.programmers].sort((a, b) => Number(b.matchingCables.length > 0) - Number(a.matchingCables.length > 0)).map(renderProgrammer)}</div>}
          </Card>
          <Card title="Discovery options" eyebrow="what Run does instead of a load">
            <div className="toggle-grid">
              <Toggle label="Detect FPGA" checked={form.detect} onChange={detect => patch({ detect })} />
              <Toggle label="Scan USB probes" checked={form.scanUsb} onChange={scanUsb => patch({ scanUsb })} />
              <Toggle label="Read Xilinx DNA" checked={form.readDna} onChange={readDna => patch({ readDna })} />
              <Toggle label="Read Xilinx XADC" checked={form.readXadc} onChange={readXadc => patch({ readXadc })} />
            </div>
            <div className="form-grid two">
              <TextField label="Status register" value={form.readRegister} onChange={readRegister => patch({ readRegister })} placeholder="Register name / command" hint="Xilinx FPGA only" />
            </div>
          </Card>
        </>}

        {activeTab === 'xvc' && <>
          <Card title="Xilinx Virtual Cable" eyebrow="network server">
            <div className="toggle-grid"><Toggle label="Start XVC server" checked={form.xvc} onChange={xvc => patch({ xvc })} /></div>
            <div className="form-grid two">
              <TextField label="Listen / remote IP" value={form.ip} onChange={ip => patch({ ip })} placeholder="127.0.0.1" />
              <TextField label="Port" value={form.port} onChange={port => patch({ port })} placeholder="3721" />
            </div>
          </Card>
          <Card title="Microcontroller integration" eyebrow="vendor-specific">
            <div className="form-grid two">
              {FileInput({ value: form.mcufw, target: "mcufw", label: "MCU firmware" })}
              {FileInput({ value: form.userFlash, target: "userFlash", label: "Gowin user flash file", hint: "LittleBee FPGA only" })}
            </div>
            <div className="toggle-grid"><Toggle label="Connect JTAG to MCU" checked={form.conmcu} onChange={conmcu => patch({ conmcu })} /></div>
          </Card>
        </>}

        {activeTab === 'catalogs' && <Card title="Supported hardware" eyebrow="as this openFPGALoader lists it" wide fill actions={<button className="button ghost" onClick={() => loadCatalog(catalogKind)}>Refresh</button>}>
          <div className="catalog-tabs">{(Object.keys(catalogLabels) as CatalogKind[]).map(kind => <button key={kind} className={catalogKind === kind ? 'active' : ''} onClick={() => loadCatalog(kind)}>{catalogLabels[kind]}</button>)}
            <input className="catalog-filter" type="search" value={catalogFilter} spellCheck={false} placeholder="Filter lines, for example xc7a or winbond" aria-label="Filter the catalog" onChange={event => setCatalogFilter(event.target.value)} /></div>
          {catalogs[catalogKind]?.loading ? <div className="empty-state">Loading {catalogLabels[catalogKind]}…</div> :
            catalogs[catalogKind]?.error ? <div className="empty-state error">{catalogs[catalogKind]?.error}</div> :
              <pre className="catalog-output" onContextMenu={event => {
                const chosen = window.getSelection()?.toString().trim() ?? '';
                openMenu(event, [copyItem('Copy the selected text', chosen), copyItem('Copy the list shown', shownCatalog), { label: 'Filter by the selected text', off: !chosen, run: () => setCatalogFilter(chosen) }]);
              }}>{shownCatalog || `Select refresh to query openFPGALoader --list-${catalogKind === 'fpga' ? 'fpga' : catalogKind}.`}</pre>}
        </Card>}

        {activeTab === 'settings' && <>
          <Card title="Engine executable" eyebrow="which openFPGALoader" wide>
            <div className="form-grid two">
              <TextField label="openFPGALoader executable" value={executableInput} onChange={setExecutableInput} placeholder="openFPGALoader or C:\\path\\to\\openFPGALoader.exe" wide hint="Absolute paths are preferred. Values are stored in gui/.openfpgaloader-gui.json." />
            </div>
            <div className="button-row"><button className="button primary" onClick={saveExecutable}>Save and test</button><button className="button ghost" disabled={browsingTarget === 'executable'} onClick={() => browseFile()}>{browsingTarget === 'executable' ? 'Browsing…' : 'Browse executable'}</button><button className="button ghost" onClick={refreshHealth}>Retest</button></div>
            <div className="settings-state">
              <div><span>Status</span><strong>{health?.available ? 'Available' : 'Unavailable'}</strong></div>
              <div><span>Resolved path</span><strong>{health?.resolvedExecutable ?? 'Not found'}</strong></div>
              <div><span>Version</span><strong>{health?.version || 'Unknown'}</strong></div>
              <div><span>Platform</span><strong>{health?.platform ?? 'Unknown'}</strong></div>
            </div>
          </Card>
          <Card title="CLI utility output" eyebrow="in the output">
            <div className="preset-grid two-column-presets">
              <button onClick={() => startUtility('version')}><strong>Version</strong><span>Run --version and capture output</span></button>
              <button onClick={() => startUtility('help')}><strong>Help reference</strong><span>Run --help and capture the complete CLI reference</span></button>
            </div>
          </Card>
          <Card title="Verbosity" eyebrow="how much it says">
            <div className="form-grid two">
              <TextField label="Verbose level" value={form.verboseLevel} onChange={verboseLevel => patch({ verboseLevel })} placeholder="-1, 0, 1, 2" />
              <div className="toggle-column"><Toggle label="Verbose output" checked={form.verbose} onChange={verbose => patch({ verbose })} /><Toggle label="Quiet output" checked={form.quiet} onChange={quiet => patch({ quiet })} /><Toggle label="Force terminal progress" checked={form.forceTerminalMode} onChange={forceTerminalMode => patch({ forceTerminalMode })} /></div>
            </div>
          </Card>
        </>}
      </div>

      <section className={consoleOpen ? 'execution-panel' : 'execution-panel collapsed'}>
        <div className="command-strip"><span>Command</span><code>{commandPreview}</code><button className="copy" onClick={() => navigator.clipboard.writeText(commandPreview)}>Copy</button><button className="copy" onClick={() => setConsoleOpen(open => !open)}>{consoleOpen ? 'Hide output' : 'Show output'}</button></div>
        {consoleOpen && <div className="console-layout" style={{ '--jobs-panel-width': `${jobsPanelWidth}px`, '--command-log-width': `${commandLogWidth}px` } as CSSProperties}>
          <div className="jobs-panel">
            <div className="panel-title">Jobs</div>
            {jobs.length === 0 && <div className="empty-jobs">No operations yet</div>}
            {jobs.slice(0, 8).map(job => <button key={job.id} className={(selectedJob?.id === job.id ? 'job active ' : 'job ') + job.status} onClick={() => setSelectedJobId(job.id)}>
              <span>{new Date(job.createdAt).toLocaleTimeString()}</span><StatusPill status={job.status} />
            </button>)}
          </div>
          <PanelResizer label="Resize jobs panel" onDelta={delta => setJobsPanelWidth(width => clampPanelWidth(width + delta))} />
          <div className="command-log">
            <div className="panel-title">Commands sent</div>
            {commandLog.length === 0 && <div className="empty-jobs">No commands executed yet</div>}
            {[...commandLog].reverse().map((entry, index) => <div key={`${entry.at}-${index}`} className="command-log-entry" onContextMenu={event => openMenu(event, [
              copyItem('Copy the command', entry.command),
              copyItem('Copy all commands', commandLog.map(item => item.command).join('\n')),
            ])}>
              <span>{entry.at} · {entry.label}</span>
              <code>{entry.command}</code>
            </div>)}
          </div>
          <PanelResizer label="Resize commands panel" onDelta={delta => setCommandLogWidth(width => clampPanelWidth(width + delta))} />
          <pre ref={consoleRef} className="console" onContextMenu={event => openMenu(event, [
            copyItem('Copy the selected text', window.getSelection()?.toString() ?? ''),
            copyItem('Copy the output', outputText),
            copyItem('Copy the command', commandPreview),
            null,
            { label: 'Collapse the console', run: () => setConsoleOpen(false) },
          ])}>{outputText || 'The output of openFPGALoader appears here.'}</pre>
        </div>}
      </section>
    </main>
    </div>
  </div>;
}
