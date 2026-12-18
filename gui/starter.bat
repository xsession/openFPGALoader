@echo off
rem openFPGALoader Control Center starter (Windows): the openFPGALoader GUI in its own window.
rem
rem   starter.bat             install deps if needed, build if needed, sync the openFPGALoader runtime,
rem                            launch the Electron app
rem   starter.bat --check     install deps + build only, do not launch (reports runtime status)
rem   starter.bat --browser   run the bundled server and open the page in a browser (no Electron window)
rem   starter.bat --rebuild   force "npm run build" before launching
rem
rem --browser runs the same server the embeddyn Lab embeds (dist\electron-backend\server.mjs); it listens on
rem PORT (default 8787) and serves dist\public\.
setlocal EnableDelayedExpansion
cd /d "%~dp0"

set "MODE=run"
set "REBUILD=0"
set "PORT=%PORT%"
if "%PORT%"=="" set "PORT=8787"
if not "%~1"=="" (
  for %%A in (%*) do (
    if /i "%%~A"=="--check" (set "MODE=check") else if /i "%%~A"=="--browser" (set "MODE=browser") else if /i "%%~A"=="--rebuild" (set "REBUILD=1") else if /i "%%~A"=="--help" goto :help else (
      echo unknown option: %%~A 1>&2
      exit /b 2
    )
  )
)

where node >nul 2>nul
if errorlevel 1 (
  echo error: Node.js 20+ not found - install it from https://nodejs.org and run starter.bat again 1>&2
  exit /b 1
)
echo.
echo == Checking Node.js ==
for /f "delims=" %%v in ('node --version') do echo node %%v
for /f "tokens=1 delims=v." %%v in ('node --version') do set "NODE_MAJOR=%%v"
if not defined NODE_MAJOR set "NODE_MAJOR=0"
if %NODE_MAJOR% LSS 20 (
  echo error: Node.js 20+ required, found %NODE_MAJOR% 1>&2
  exit /b 1
)
for /f "delims=" %%v in ('npm --version') do echo npm %%v

echo.
echo == Installing dependencies ==
set "NEED_CI=0"
if not exist node_modules set "NEED_CI=1"
if not exist node_modules\.package-lock.json set "NEED_CI=1"
if "%NEED_CI%"=="0" (
  powershell -NoProfile -Command "exit [int]((Get-Item 'package-lock.json').LastWriteTime -gt (Get-Item 'node_modules\.package-lock.json').LastWriteTime)" >nul 2>nul
  if errorlevel 1 set "NEED_CI=1"
)
if "%NEED_CI%"=="1" (
  call npm ci
  if errorlevel 1 exit /b 1
) else (
  echo dependencies up to date
)

echo.
echo == Building ==
set "NEED_BUILD=%REBUILD%"
if not exist dist\public\index.html set "NEED_BUILD=1"
if not exist dist\electron-backend\server.mjs set "NEED_BUILD=1"
if not exist dist\electron\main.cjs set "NEED_BUILD=1"
if "%NEED_BUILD%"=="1" (
  call npm run build
  if errorlevel 1 exit /b 1
) else (
  echo build artifacts present - use --rebuild to force
)

if /i "%MODE%"=="check" (
  echo.
  echo == openFPGALoader runtime ==
  if exist runtime\openFPGALoader.exe (
    echo bundled: runtime\openFPGALoader.exe
  ) else (
    echo no bundled runtime\openFPGALoader.exe - the GUI will search the repo build dirs and PATH,
    echo or build one on the next run - sync:runtime
  )
  echo.
  echo Check complete - run starter.bat to open the Control Center.
  exit /b 0
)

echo.
echo == Syncing openFPGALoader runtime ==
call npm run sync:runtime
if errorlevel 1 exit /b 1

if /i "%MODE%"=="browser" (
  echo.
  echo == Starting the server ==
  start "openFPGALoader server" /min cmd /c "node dist\electron-backend\server.mjs"
  powershell -NoProfile -Command "$ok=$false; foreach($i in 1..60){ try { $r=Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:%PORT%/api/health' -TimeoutSec 2; if($r.StatusCode -lt 500){$ok=$true;break} } catch { Start-Sleep -Milliseconds 400 } }; if(-not $ok){exit 1}"
  if errorlevel 1 (
    echo error: server did not answer on port %PORT% 1>&2
    exit /b 1
  )
  echo openFPGALoader Control Center: http://127.0.0.1:%PORT%/
  start "" "http://127.0.0.1:%PORT%/"
  exit /b 0
)

echo.
echo == Starting openFPGALoader Control Center ==
if not exist node_modules\electron\dist\electron.exe (
  echo Electron binary missing - rebuilding the electron package...
  call npm rebuild electron
)
if not exist node_modules\electron\dist\electron.exe (
  echo error: Electron is not installed - its postinstall did not run. Try: cd node_modules\electron ^&^& node install.js 1>&2
  exit /b 1
)
node scripts\run-electron.mjs
exit /b %ERRORLEVEL%

:help
echo openFPGALoader Control Center starter - the openFPGALoader GUI in its own window.
echo.
echo   starter.bat             install deps if needed, build if needed, sync runtime, launch Electron
echo   starter.bat --check     install deps + build only, do not launch (reports runtime status)
echo   starter.bat --browser   run the bundled server and open the page in a browser (no Electron window)
echo   starter.bat --rebuild   force "npm run build" before launching
echo.
echo --browser runs dist\electron-backend\server.mjs on PORT ^(default 8787^).
exit /b 0
