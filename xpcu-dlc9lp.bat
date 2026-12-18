@echo off
rem ============================================================
rem  Xilinx Platform Cable USB (DLC9LP) helper for openFPGALoader
rem ------------------------------------------------------------
rem  What it does:
rem    - forces the accelerated XPCU transfer engine
rem    - points OPENFPGALOADER_DATA_DIR at the repo firmware
rem      (deploy\ise_programmer_bins\xusb_*.hex) so the cable
rem      code can find xusb_xlp.hex for CPLD recovery
rem    - points OPENFPGALOADER_SOJ_DIR at the SPI-over-JTAG
rem      bridge bitstreams in the source tree
rem    - detects which USB PID the cable currently presents and
rem      picks the matching cable name (0008 / 000d / 0013)
rem    - forces the documented-good DLC9LP firmware pair
rem      xusb_emb.hex (0404) -> xusb_xlp.hex (0517) instead of
rem      the DLC10 xp2 chain, which leaves this cable's CPLD
rem      unconfigured (version fffe)
rem    - openFPGALoader then auto-recovers a dead cable CPLD
rem      (version 0000) by reloading xusb_xlp.hex into FX2 RAM
rem
rem  Usage (from this folder):
rem    xpcu-dlc9lp.bat --fpga-part xc6slx9tqg144 --external-flash --dump-flash out.mcs
rem    xpcu-dlc9lp.bat --detect
rem    xpcu-dlc9lp.bat --fpga-part xc6slx9tqg144 --external-flash -f firmware.mcs
rem
rem  Notes:
rem    - xusb_xlp.hex lives in FX2 RAM only: after a USB power
rem      cycle the cable boots its EEPROM/bootloader firmware
rem      (CPLD dead) and the recovery reload runs again
rem      automatically (~30 s extra on the first run).
rem    - If a run ever stalls with "claim interface failed" or
rem      "Unable to prime", unplug/replug the programmer first.
rem ============================================================
setlocal
set "REPO=%~dp0"
if "%REPO:~-1%"=="\" set "REPO=%REPO:~0,-1%"
set "OFL=%REPO%\out\build\windows-release-static-full\openFPGALoader.exe"
set "FW=%REPO%\deploy\ise_programmer_bins"

if not exist "%OFL%" (
    echo ERROR: openFPGALoader.exe not found:
    echo   %OFL%
    echo Build it first or fix the path in this script.
    pause
    exit /b 1
)

set "OPENFPGALOADER_XPCU_ACCELERATED=1"
set "OPENFPGALOADER_DATA_DIR=%FW%"
set "OPENFPGALOADER_SOJ_DIR=%REPO%\src\transport_db\spiOverJtag"

rem --- DLC9LP firmware pair: emb(0404) stage-1, xlp(0517) upgrade ---
rem XUSB_FIRMWARE overrides stage-1 for any cold PID; XP2_FIRMWARE is
rem the upgrade slot used when the cable enumerates as 03fd:0013.
set "OPENFPGALOADER_XUSB_FIRMWARE=%FW%\xusb_emb.hex"
set "OPENFPGALOADER_XUSB_XP2_FIRMWARE=%FW%\xusb_xlp.hex"

rem --- pick the cable name matching the live USB PID ---
set "CABLE=xilinxPlatformCableUsb_initialized"
"%OFL%" --scan-usb 2>nul | findstr /C:"0x03fd:0x000d" >nul && set "CABLE=xilinxPlatformCableUsb_alt"
"%OFL%" --scan-usb 2>nul | findstr /C:"0x03fd:0x0013" >nul && set "CABLE=xilinxPlatformCableUsb"

echo Using cable: %CABLE%
"%OFL%" -c %CABLE% %*
set "RC=%errorlevel%"
endlocal & exit /b %RC%
