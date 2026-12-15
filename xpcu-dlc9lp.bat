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
rem      cycle the cable boots its factory firmware (CPLD dead)
rem      and the recovery reload runs again automatically.
rem    - If a run ever stalls with "claim interface failed" or
rem      "Unable to prime", unplug/replug the programmer first.
rem ============================================================
setlocal
set "REPO=%~dp0"
if "%REPO:~-1%"=="\" set "REPO=%REPO:~0,-1%"
set "OFL=%REPO%\out\build\windows-release-static-full\openFPGALoader.exe"

if not exist "%OFL%" (
    echo ERROR: openFPGALoader.exe not found:
    echo   %OFL%
    echo Build it first or fix the path in this script.
    pause
    exit /b 1
)

set "OPENFPGALOADER_XPCU_ACCELERATED=1"
set "OPENFPGALOADER_DATA_DIR=%REPO%\deploy\ise_programmer_bins"
set "OPENFPGALOADER_SOJ_DIR=%REPO%\src\transport_db\spiOverJtag"

"%OFL%" -c xilinxPlatformCableUsb %*
set "RC=%errorlevel%"
endlocal & exit /b %RC%
