# openFPGALoader Control Center

A professional TypeScript GUI for `openFPGALoader`. It provides a local browser-based workstation for building, running, monitoring, and inspecting openFPGALoader operations without constructing command lines manually.

## Highlights

- React + TypeScript frontend with a persistent operation console and job history
- TypeScript/Express backend that launches `openFPGALoader` safely with argument arrays (no shell interpolation)
- Live stdout/stderr streaming through Server-Sent Events
- Bitstream, bridge, firmware, MCU firmware, and user-flash file selection through native file browsing or upload
- Connected-programmer inventory with cable-profile selection and per-probe FPGA-chain detection
- Hardware catalog browser backed by live `--list-boards`, `--list-cables`, `--list-fpga`, and `--list-flash` output
- Command preview before execution plus an exact executed-command log
- Resizable jobs, command-log, and console panels
- Configurable executable discovery for Windows, Linux, and macOS

## First load

The Program page goes in three steps: the programmer (Find connected programmers lists the USB
probes, picks the likely cable profile of each and asks each one which FPGA it sees with
`--detect`, a read-only JTAG IDCODE scan; when one programmer answers, the form gets its cable or
board, its serial (else bus:device) and the chain index, and `--fpga-part` when the boards with that
FPGA agree on one; the probe's card then offers only the boards that carry the detected FPGA), the
bitstream (its size and date are shown, a missing file is flagged, recently loaded
files are offered while typing) and the operation. The Run button names what it does (Load into
SRAM, Write to flash, Read flash to file), stays off with the reason above the page while something
is missing, asks before anything that writes non-volatile memory, and runs on Ctrl+Enter. The line
under the title bar says how the last run ended: its duration, or its exit code and last output line.

## Feature coverage

The operation model exposes the current openFPGALoader feature surface, including:

- SRAM programming, flash programming, flash dumping, and automatic mode
- Intel HEX or raw-binary flash dump output
- Board, cable, serial-device, JTAG-chain index, FPGA part, frequency, file type, and offset selection
- FTDI, CMSIS-DAP, DFU, SPI, remote bitbang, and XVC connection settings
- USB VID/PID, bus/device number, cable index, USB serial, deprecated FTDI serial, FTDI channel, and status-pin selection
- Custom pin mappings and additional non-FPGA JTAG chain devices
- spiOverJtag bridge and probe-firmware controls, including Xilinx Platform Cable USB firmware options
- External flash selection/detection, multi-flash targeting, flash sectors, quad mode, read size, protection, unprotection, bulk erase, verification, bridge-load skipping, and reset skipping
- FPGA detection, USB probe scanning, Xilinx DNA/XADC/status-register reads
- Xilinx Virtual Cable server mode
- MCU firmware programming/connectivity and Gowin user-flash files
- Quiet, verbose, verbose-level, and terminal-progress controls
- Built-in `--help` and `--version` utility execution

## Image check and start-up doctor

The Program page reads the chosen file and shows its part, design, date, IDCODE, encryption, compression and SHA-256
(Xilinx `.bit`, `.bin` and `.mcs`, Lattice ECP5 `.bit`, Gowin `.fs`). When step 1 has found a chip and the image was
built for another one, Run is blocked.

**Diagnostics → Why did it not start?** reads the status register of a Xilinx 7-series FPGA and explains why DONE is
low. The same explanation appears after a failed load.

Jobs are kept in `jobs/` and are still listed after a restart.

## Quick start

```sh
cd gui
npm install
npm run dev
```

Open the Vite URL shown in the terminal, normally <http://127.0.0.1:5173>.

The backend listens on port `8787` and the frontend development server proxies `/api` requests to it.

## Production build

```sh
cd gui
npm run build
npm start
```

Then open <http://127.0.0.1:8787>.


## Desktop application

On Windows, the repository-root `start-gui.bat` is the simplest launcher. It starts an existing unpacked desktop build when available, or installs/builds and launches the development desktop application on first use. Use `start-gui.bat --dev` to force the development path.

The GUI can also run as a self-contained Electron desktop application. Electron starts an embedded, dependency-bundled backend on a random localhost port, then loads the production interface in a hardened `BrowserWindow` with Node integration disabled.

```sh
cd gui
npm install
npm run desktop
```

The first launch may download the Electron runtime. The desktop launcher removes any inherited `ELECTRON_RUN_AS_NODE` variable so shells started from Electron-based development tools cannot accidentally launch the application as plain Node.js. Persistent uploads and executable settings are stored below Electron's per-user `userData` directory rather than inside the installation folder.

`starter.bat` / `starter.sh` in this folder do the same with fewer surprises: dependencies are installed (`npm ci`), the app rebuilt (`npm run build`) and the openFPGALoader runtime synced (`npm run sync:runtime`) only when needed. `starter --check` verifies the setup without launching, `starter --browser` runs the bundled `dist/electron-backend/server.mjs` on `PORT` (default 8787) and opens the page in a browser, and `--rebuild` forces a rebuild. The repository-root `start-gui.bat` remains the simplest launcher on Windows and still prefers an unpacked packaged build under `release/` when present.

## Desktop packaging

Create an unpacked test application in `gui/release/`:

```sh
npm run pack
```

Create installers/packages for the current platform:

```sh
npm run dist
```

Platform-specific forms:

```sh
npm run dist:win     # Windows NSIS installer + portable executable
npm run dist:linux   # AppImage + tar.gz
npm run dist:mac     # DMG + zip
```

The generated artifacts are written to `gui/release/`. Windows packaging produces both an NSIS installer and a portable executable. macOS installer signing/notarization and Windows code signing are intentionally not configured; add organization-specific certificates before public distribution.

### Bundling the openFPGALoader executable

The desktop application can either use an external executable configured in **Settings** or bundle one into `resources/runtime`.

Automatic staging:

```sh
# Optional: point to a custom executable first
export OPENFPGALOADER_EXECUTABLE=/path/to/openFPGALoader
npm run sync:runtime
npm run dist
```

If no existing executable is found, `sync:runtime` attempts to build one from the repository and then bundles the result. On Windows it first tries the redistributable, full-featured `windows-release-static-full` CMake preset (using a detected MSYS2 MinGW64 installation when available) and then falls back to the low-dependency `windows-debug-minimal` preset. The static full build is strongly preferred because the minimal build does not include FTDI/libusb cable support. To select a specific preset:

```sh
# PowerShell
$env:OPENFPGALOADER_BUILD_PRESET="windows-release-static-full"
npm run sync:runtime
```

Set `OPENFPGALOADER_BUILD=0` to disable the automatic build fallback. On Windows, `sync:runtime` also copies DLLs located beside the selected executable; the preferred static Windows build normally has no bundled runtime DLL dependencies. If no executable can be found or built, packaging still succeeds and the application remains externally configurable through **Settings**. When the selected executable ships a `share/openFPGALoader` data directory (board bitstreams, spiOverJtag bridges, firmware, drivers), `sync:runtime` also copies it into `runtime/share/openFPGALoader`, and the backend exports `OPENFPGALOADER_DATA_DIR` for bundled runtimes so packaged builds stay self-contained. Runtime binaries are ignored by git; only `runtime/README.txt` is tracked.

### Desktop architecture

- `electron/main.ts` is bundled to `dist/electron/main.cjs`
- `server/index.ts`, Express, and runtime dependencies are bundled to `dist/electron-backend/server.mjs`
- `dist/public/` contains the React production build
- Backend/public files are unpacked from ASAR because the backend runs through `ELECTRON_RUN_AS_NODE`
- The frontend, backend, and openFPGALoader process never execute through a shell command string
- The control API binds only to `127.0.0.1`, rejects non-loopback origins, disables framing, and applies a restrictive content-security policy

## Executable discovery

The backend searches, in order:

1. The path saved in the Settings page
2. `OPENFPGALOADER_EXECUTABLE`
3. Common repository build locations such as `../build/openFPGALoader.exe`
4. The staged runtime bundle at `runtime/openFPGALoader.exe` (or the platform-equivalent executable name)
5. `openFPGALoader` / `openFPGALoader.exe` on `PATH`

For reliable operation, set an absolute path in **Settings** after building openFPGALoader.

## Notes

- Browse buttons open the operating-system file picker on the computer the backend runs on (`POST /api/browse`) and insert the selected local path directly. Upload buttons copy the selected file into the backend upload directory and insert that server-local path instead.
- The dialog starts at the path already in the field (relative paths from the folder openFPGALoader runs in). In **Read flash to file** mode the bitstream field is the output: Browse opens a **Save** dialog, where a new file name may be typed and an existing file is only replaced after a confirmation.
- The picker is PowerShell's file dialog on Windows, `osascript` on macOS, and `zenity` (GNOME and most desktops) or else `kdialog` (KDE) on Linux and the BSDs. Without either, Browse says so and the path is typed instead. `npm test` runs `tests/path-fields.test.ts`, which checks the dialog commands and that every path field has a Browse button.
- Manual paths may also be typed directly. In browser mode, relative paths are interpreted from the repository root. In desktop mode, relative paths are interpreted from the user home directory unless `OFL_REPO_ROOT` is set.
- Flash writes, protection changes, and bulk erase operations can permanently modify target memory. Always review the generated command before running.

## Embedding and links

`OFL_EMBED_ORIGINS` lists the loopback origins that may show the page in a frame; without it `X-Frame-Options: DENY` stays. Links: `?file=` (the bitstream; clears the kept board and part and selects Load into SRAM), `?part=`, `?board=`, `?cable=`, `?mode=`, `?tab=`, `?embed=1` (no brand block). The operation form is kept in the browser between visits.
