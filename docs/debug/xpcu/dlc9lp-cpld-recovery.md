# Xilinx Platform Cable USB DLC9LP: factory firmware leaves CPLD unconfigured

Date: 2026-12-15
Host: Windows, WinUSB, locally built `openFPGALoader.exe`
Cable: Xilinx Platform Cable USB, model **DLC9LP** (`03fd:0008` once
initialized)
Target: Spartan-6 `XC6SLX9T-QG144`, ST M25P40 SPI flash

## Symptoms

A DLC9LP shows two related failure states depending on which firmware is
running:

**Factory EEPROM firmware `0405`** (device already initialized, `03fd:0008`):

```text
FX2 version:    0405
CPLD version:   0000
Const0 version: 03b5
Const1 version: 0004
Const2 version: 0605
status 40 connected: yes
XPCU control write failed after retries: post-prime speed
JTAG init failed with: Unable to prime XPCU accelerated transfer engine
```

**XP2 path** (cold boot `03fd:0013` — the DLC9LP presents the same cold
PID as a genuine Platform Cable USB II, so the standard XP2 loader runs):

```text
firmware_file : ...\xusb_xp2_loader.hex
XPCU XP2 upgrade firmware: ...\xusb_xp2.hex (version 0961)
FX2 version:    0961
CPLD version:   fffe
status 01 connected: no
XPCU accelerated transfer engine primed
FX2 read error: LIBUSB_ERROR_TIMEOUT
XPCU bulk IN transfer failed on endpoint 0x86
```

`0xfffe` is the same class of failure documented for the DLC10: the
cable-internal programmable logic is not configured, so JTAG scans return
floating garbage (e.g. repeated `0x1` "Efinix Trion" phantom devices).

In both states a failed accelerated prime or bulk transfer can stall
endpoint zero / drop the device (`LIBUSB_ERROR_NO_DEVICE`) until the next
**power** cycle — a USB port reset is not enough; the FX2 firmware keeps
running.

## Root cause

The DLC9LP boots FX2 firmware `0405` from EEPROM. That image never
initializes the cable-internal programmable logic: `GET_VERSION` for the
CPLD returns `0x0000` (healthy cables report e.g. `0x0012`). The
accelerated bulk engine primes through that logic, so the final
`SET_SPEED 0x12` control write stalls endpoint zero.

A second programmer of a different revision showed `CPLD 0012`,
`status 0x43`, FX2 `0405` and worked end to end — confirming the FX2
image is fine and only the CPLD initialization is missing.

## Fix: reload `xusb_xlp.hex` into FX2 RAM

`xusb_xlp.hex` (firmware `0x0517`, shipped in
`deploy/ise_programmer_bins/`) is the second-stage image verified for
the embedded/original cable family. It initializes the CPLD correctly:

```text
XPCU XP2 upgrade firmware: ...\xusb_xlp.hex (version 0517)
FX2 version:    0517
CPLD version:   0012
status 43 connected: yes
XPCU accelerated transfer engine primed
index 0:
    idcode 0x4001093
    family spartan6
    model  xc6slx9
```

The reload uses the FX2 `0xA0` vendor loader, which the running `0405`
firmware still accepts, so no cold bootloader (`03fd:000d`/`0013`) is
required.

### Automatic recovery (current builds)

When the cable reports `CPLD version == 0x0000` **or** `0xfffe` and the
FX2 firmware is not already `0x0517`, openFPGALoader reloads
`xusb_xlp.hex` once, re-runs endpoint discovery, and continues normally.
If the CPLD still reports an invalid version afterwards, a warning points
at the Xilinx `.fmwr` boundary (genuine DLC10 units). The firmware is
found via `OPENFPGALOADER_XUSB_XLP_FIRMWARE` or
`<dataDir>/xusb_xlp.hex` (packaged installs; for a source tree set
`OPENFPGALOADER_DATA_DIR` to `deploy/ise_programmer_bins`). Opt out with
`OPENFPGALOADER_XPCU_SKIP_XLP_RECOVERY=1`.

### Manual workaround (older builds)

```powershell
$env:OPENFPGALOADER_XUSB_XP2_FIRMWARE="E:\GIT\openFPGALoader\deploy\ise_programmer_bins\xusb_xlp.hex"
$env:OPENFPGALOADER_XPCU_ACCELERATED=1
.\openFPGALoader.exe -c xilinxPlatformCableUsb --detect
```

The `XP2_FIRMWARE` variable repurposes the second-stage upgrade slot;
`auto_upgrade` performs the same `reload_firmware` on the running
device.

## Firmware family mismatch: DLC9LP presents `03fd:0013`

The DLC9LP is an *embedded-family* cable (FX2 + small CPLD + I2C EEPROM,
no internal FPGA). Its correct firmware pair is `xusb_emb.hex` (`0404`)
→ `xusb_xlp.hex` (`0517`) — the pair verified in
`technical-reproduction.md` ("proper `0404`/`0517` pair").

However this unit cold-enumerates as `03fd:0013` — the same PID as a
genuine Platform Cable USB II / DLC10 — so the default cable selection
runs the **XP2 chain** (`xusb_xp2_loader.hex` → `xusb_xp2.hex` `0961`).
XP2 firmware is built for the DLC10's internal FPGA overlay; on the
DLC9LP it leaves the CPLD at `0xfffe`, and even after the XLP recovery
reload the cable can remain in a degraded state (bulk endpoints wedge
right after prime, or TDO returns garbage).

`xpcu-dlc9lp.bat` therefore forces the embedded pair regardless of the
PID the cable presents:

```bat
set "OPENFPGALOADER_XUSB_FIRMWARE=...\xusb_emb.hex"
set "OPENFPGALOADER_XUSB_XP2_FIRMWARE=...\xusb_xlp.hex"
```

`XUSB_FIRMWARE` overrides the stage-1 image for any cold PID;
`XP2_FIRMWARE` fills the `0013` upgrade slot with XLP, producing the
`0404 → 0517` sequence through either entry path. The script also
scans `--scan-usb` first and selects `xilinxPlatformCableUsb_initialized`
(`0008`), `_alt` (`000d`) or the default (`0013`) to match the live PID.

## Verified result

```powershell
.\openFPGALoader.exe -c xilinxPlatformCableUsb_initialized `
  --fpga-part xc6slx9tqg144 --external-flash --dump-flash flash_dump.mcs
```

```text
SOJ version: 1.000000
JEDEC ID: 0x202013
Detected: ST M25P40 8 sectors size: 4Mb
Auto dump size: 524288 bytes
Read flash : 100%
```

`flash_dump.mcs` contains the `AA995566` sync word — a valid Spartan-6
bitstream.

## Operational notes

- `xusb_xlp.hex` lives in FX2 **RAM** only. Every USB power cycle
  returns the cable to factory `0405` + dead CPLD; the recovery reload
  simply runs again on the next invocation.
- While XLP is loaded, `-c xilinxPlatformCableUsb_initialized` opens
  `03fd:0008` directly and skips the ~30 s reload.
- `OPENFPGALOADER_XPCU_ACCELERATED` must not remain set from an earlier
  session when testing control-bitbang: on Windows it overrides
  `OPENFPGALOADER_XPCU_CONTROL_BITBANG`.
- If EP0 is already stalled (`claim interface failed` /
  `LIBUSB_ERROR_NOT_FOUND`), power-cycle the programmer before
  retrying — software resets do not clear the hung FX2 state.

## Launching from a GUI or another tool

Environment variables are the only configuration channel; a GUI wrapper
inherits whatever Windows user environment is set. To make every launcher
work without a wrapper script, persist the variables once (new processes
pick them up; already-open terminals keep the old environment):

```powershell
setx OPENFPGALOADER_XPCU_ACCELERATED 1
setx OPENFPGALOADER_DATA_DIR "E:\GIT\openFPGALoader\deploy\ise_programmer_bins"
setx OPENFPGALOADER_SOJ_DIR "E:\GIT\openFPGALoader\src\transport_db\spiOverJtag"
setx OPENFPGALOADER_EXECUTABLE "E:\GIT\openFPGALoader\out\build\windows-release-static-full\openFPGALoader.exe"
```

For an installed (non-development) openFPGALoader the packaged
`share/openFPGALoader` directory already contains `xusb_*.hex` and the
bridge bitstreams, so only `OPENFPGALOADER_XPCU_ACCELERATED=1` is needed.

### Control Center (Electron GUI)

The GUI backend resolves the CLI in this order: Settings path →
`OPENFPGALOADER_EXECUTABLE` → repo build outputs → packaged runtime →
`PATH`, and passes the process environment through to the CLI unchanged.
Two consequences:

- `OPENFPGALOADER_EXECUTABLE` must point at a **current** build — the
  bundled `gui/runtime/openFPGALoader.exe` and the packaged
  `resources/runtime/` binaries can be stale (they predate the CPLD
  recovery and the `.cor` package fix).
- Restart the Control Center after `setx`; Electron only inherits the
  user environment of processes started after the change.

For a double-clickable entry point use `xpcu-dlc9lp.bat` — it sets all
variables, forces the `0404 → 0517` firmware pair, auto-detects the live
USB PID, and forwards every argument to `openFPGALoader.exe -c <cable>`.

## References

- [XPCU technical reproduction notes](technical-reproduction.md)
- [XPCU Windows debug report](windows-debug-report.md)
- Helper script: `xpcu-dlc9lp.bat` (repository root)
