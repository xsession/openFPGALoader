import { app, BrowserWindow, dialog, Menu, shell } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';

const productName = 'openFPGALoader Control Center';
let backend: ChildProcess | null = null;
let backendPort = 0;
let mainWindow: BrowserWindow | null = null;
let backendOutput = '';
let booting = false;

function developmentRoot(): string {
  return path.resolve(__dirname, '..', '..');
}

function applicationRoot(): string {
  const root = developmentRoot();
  if (!app.isPackaged) return root;
  const unpackedRoot = root.endsWith(`app.asar`) ? `${root.slice(0, -'app.asar'.length)}app.asar.unpacked` : root;
  const bundledServer = path.join(unpackedRoot, 'dist', 'electron-backend', 'server.mjs');
  return existsSync(bundledServer) ? unpackedRoot : root;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      if (!address || typeof address === 'string') {
        probe.close();
        reject(new Error('Unable to allocate a local backend port'));
        return;
      }
      const { port } = address;
      probe.close(error => error ? reject(error) : resolve(port));
    });
  });
}

function ping(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const request = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 900 }, response => {
      response.resume();
      resolve(Boolean(response.statusCode && response.statusCode < 500));
    });
    request.once('error', () => resolve(false));
    request.once('timeout', () => { request.destroy(); resolve(false); });
  });
}

async function waitForBackend(port: number, timeoutMs = 12000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await ping(port)) return;
    if (backend?.exitCode !== null && backend?.exitCode !== undefined) break;
    await new Promise(resolve => setTimeout(resolve, 180));
  }
  throw new Error(`The embedded openFPGALoader backend did not start.\n\n${backendOutput.trim()}`);
}

function executableFileName(): string {
  return process.platform === 'win32' ? 'openFPGALoader.exe' : 'openFPGALoader';
}

function startBackend(root: string, port: number): void {
  const serverEntry = path.join(root, 'dist', 'electron-backend', 'server.mjs');
  if (!existsSync(serverEntry)) throw new Error(`Missing embedded backend: ${serverEntry}`);

  const dataDir = path.join(app.getPath('userData'), 'backend');
  const runtimeExecutable = app.isPackaged
    ? path.join(process.resourcesPath, 'runtime', executableFileName())
    : path.join(root, 'runtime', executableFileName());

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    OFL_GUI_ROOT: root,
    OFL_DATA_DIR: dataDir,
    OFL_REPO_ROOT: app.getPath('home'),
    PORT: String(port)
  };
  if (!env.OPENFPGALOADER_EXECUTABLE && existsSync(runtimeExecutable)) env.OPENFPGALOADER_EXECUTABLE = runtimeExecutable;

  backendOutput = '';
  const child = spawn(process.execPath, [serverEntry], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  backend = child;
  child.stdout.on('data', chunk => { backendOutput += chunk.toString(); backendOutput = backendOutput.slice(-10000); });
  child.stderr.on('data', chunk => { backendOutput += chunk.toString(); backendOutput = backendOutput.slice(-10000); });
  child.once('exit', (code, signal) => {
    console.log(`openFPGALoader backend exited: code=${code ?? 'none'} signal=${signal ?? 'none'}`);
    if (backend === child) backend = null;
  });
}

function stopBackend(): void {
  if (backend && backend.exitCode === null) backend.kill();
  backend = null;
}

async function createWindow(): Promise<void> {
  const root = applicationRoot();
  const backendHealthy = backendPort !== 0 && backend !== null && await ping(backendPort);
  if (!backendHealthy) {
    stopBackend();
    backendPort = await freePort();
    startBackend(root, backendPort);
    await waitForBackend(backendPort);
  }

  const iconPath = path.join(developmentRoot(), 'assets', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 960,
    minWidth: 1040,
    minHeight: 700,
    show: false,
    title: productName,
    backgroundColor: '#05070a',
    autoHideMenuBar: true,
    icon: existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  await mainWindow.loadURL(`http://127.0.0.1:${backendPort}/`);
}

async function boot(): Promise<void> {
  if (booting) return;
  booting = true;
  Menu.setApplicationMenu(null);
  try {
    await createWindow();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    dialog.showErrorBox(productName, message);
    app.quit();
  } finally {
    booting = false;
  }
}

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(boot);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void boot();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('before-quit', stopBackend);
  process.on('exit', stopBackend);
}
