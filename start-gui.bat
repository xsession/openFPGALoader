@echo off
setlocal EnableExtensions

rem Prevent Electron from being launched as plain Node.js when this script is
rem started from another Electron-based development tool.
set ELECTRON_RUN_AS_NODE=

set "ROOT_DIR=%~dp0"
set "GUI_DIR=%ROOT_DIR%gui"
set "PACKAGED_APP=%GUI_DIR%\release\win-unpacked\openFPGALoader Control Center.exe"

title openFPGALoader Control Center

if /i not "%~1"=="--dev" (
    if exist "%PACKAGED_APP%" (
        echo Starting packaged openFPGALoader Control Center...
        start "" "%PACKAGED_APP%"
        exit /b 0
    )
)

if not exist "%GUI_DIR%\package.json" (
    echo ERROR: GUI directory not found: "%GUI_DIR%"
    pause
    exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
    echo ERROR: npm was not found on PATH. Install Node.js first.
    pause
    exit /b 1
)

pushd "%GUI_DIR%"

if not exist "node_modules" (
    echo Installing GUI dependencies...
    call npm install
    if errorlevel 1 goto failed
)

echo Building and starting openFPGALoader Control Center...
echo This can take a few minutes on the first run.
call npm run desktop
if errorlevel 1 goto failed

popd
exit /b 0

:failed
echo.
echo ERROR: openFPGALoader Control Center did not start.
echo Review the messages above for details.
popd
pause
exit /b 1
