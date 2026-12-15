import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(root, '..');
const isWindows = process.platform === 'win32';
const executableName = isWindows ? 'openFPGALoader.exe' : 'openFPGALoader';

function pathExecutables() {
  return (process.env.PATH ?? '')
    .split(path.delimiter)
    .filter(Boolean)
    .map(dir => path.join(dir, executableName));
}

function nestedBuildExecutables(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => path.join(directory, entry.name, executableName));
}

function candidatePaths() {
  return [
    process.env.OPENFPGALOADER_EXECUTABLE,
    path.join(repoRoot, 'build', executableName),
    path.join(repoRoot, 'build', 'src', executableName),
    ...nestedBuildExecutables(path.join(repoRoot, 'build')),
    path.join(repoRoot, 'out', executableName),
    path.join(repoRoot, 'out', 'build', 'windows-release-static-full', executableName),
    path.join(repoRoot, 'out', 'build', 'windows-debug-full', executableName),
    path.join(repoRoot, 'out', 'build', 'windows-debug-minimal', executableName),
    ...nestedBuildExecutables(path.join(repoRoot, 'out', 'build')),
    path.join(root, 'runtime', executableName),
    ...pathExecutables()
  ].filter(Boolean);
}

function findExecutable() {
  return candidatePaths().find(candidate => existsSync(candidate));
}

function cmakeAvailable() {
  const result = spawnSync('cmake', ['--version'], { stdio: 'ignore', shell: false, env: buildEnvironment() });
  return !result.error && result.status === 0;
}

function msys2Root() {
  if (!isWindows) return null;
  const candidates = [process.env.MSYS2_ROOT, 'C:\\msys64', 'C:\\tools\\msys64'].filter(Boolean);
  return candidates.find(candidate =>
    existsSync(path.join(candidate, 'mingw64', 'bin', 'g++.exe')) &&
    existsSync(path.join(candidate, 'mingw64', 'bin', 'pkg-config.exe'))) ?? null;
}

function buildEnvironment() {
  const env = { ...process.env };
  const msysRoot = msys2Root();
  if (!msysRoot) return env;

  const mingwBin = path.join(msysRoot, 'mingw64', 'bin');
  const usrBin = path.join(msysRoot, 'usr', 'bin');
  const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH';
  env[pathKey] = [mingwBin, usrBin, env[pathKey] ?? ''].filter(Boolean).join(path.delimiter);
  if (!env.CC) env.CC = path.join(mingwBin, 'gcc.exe');
  if (!env.CXX) env.CXX = path.join(mingwBin, 'g++.exe');
  return env;
}

function runBuildCommand(args) {
  console.log(`[runtime] cmake ${args.join(' ')}`);
  const result = spawnSync('cmake', args, { cwd: repoRoot, stdio: 'inherit', shell: false, env: buildEnvironment() });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`cmake ${args.join(' ')} exited with status ${result.status}`);
}

function buildWithPreset(preset) {
  runBuildCommand(['--preset', preset]);
  runBuildCommand(['--build', '--preset', preset, '--parallel']);
}

function buildWithoutPreset() {
  const buildDir = path.join(repoRoot, 'out', 'build', 'gui-runtime');
  const configureArgs = ['-S', repoRoot, '-B', buildDir, '-DCMAKE_BUILD_TYPE=Release'];
  if (isWindows) configureArgs.push('-G', 'MinGW Makefiles');
  runBuildCommand(configureArgs);
  runBuildCommand(['--build', buildDir, '--target', 'openFPGALoader', '--parallel']);
}

function buildOpenFPGALoader() {
  if ((process.env.OPENFPGALOADER_BUILD ?? '').toLowerCase() === '0') {
    console.log('[runtime] Automatic openFPGALoader build disabled by OPENFPGALOADER_BUILD=0.');
    return false;
  }
  if (!cmakeAvailable()) {
    console.log('[runtime] CMake was not found; unable to build openFPGALoader automatically.');
    return false;
  }

  const configuredPreset = process.env.OPENFPGALOADER_BUILD_PRESET;
  const presets = configuredPreset ? [configuredPreset] : isWindows ? ['windows-release-static-full', 'windows-debug-minimal'] : [''];
  console.log('[runtime] No executable found; building openFPGALoader from the repository...');
  for (const preset of presets) {
    try {
      if (preset) buildWithPreset(preset); else buildWithoutPreset();
      return true;
    } catch (error) {
      const label = preset || 'manual CMake configuration';
      console.error(`[runtime] Build with ${label} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return false;
}

let source = findExecutable();
if (!source && buildOpenFPGALoader()) source = findExecutable();

if (!source) {
  console.log('No openFPGALoader executable found; runtime bundle will remain external/configurable.');
  process.exit(0);
}

const runtimeDir = path.join(root, 'runtime');
mkdirSync(runtimeDir, { recursive: true });
const destination = path.join(runtimeDir, executableName);
if (path.resolve(source) !== path.resolve(destination)) copyFileSync(source, destination);
if (!isWindows) chmodSync(destination, 0o755);

if (isWindows) {
  const sourceDir = path.dirname(source);
  for (const entry of readdirSync(sourceDir)) {
    if (entry.toLowerCase().endsWith('.dll')) copyFileSync(path.join(sourceDir, entry), path.join(runtimeDir, entry));
  }
}

const shareSource = path.join(path.dirname(source), '..', 'share', 'openFPGALoader');
if (existsSync(shareSource)) {
  const shareDest = path.join(runtimeDir, 'share', 'openFPGALoader');
  rmSync(shareDest, { recursive: true, force: true });
  mkdirSync(path.dirname(shareDest), { recursive: true });
  cpSync(shareSource, shareDest, { recursive: true });
  console.log(`Bundled runtime data: ${shareSource} -> ${shareDest}`);
}
console.log(`Bundled runtime executable: ${source} -> ${destination}`);
