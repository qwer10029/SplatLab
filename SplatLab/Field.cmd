@echo off
setlocal
if /i "%~1"=="offline" (
 call "%~dp0Offline.cmd"
 exit /b
)
cd /d "%~dp0.."
call "tools\find-node.cmd" 22 4
if /i "%~1"=="--check" (
  if errorlevel 1 exit /b 1
  "%runtime%" --version
  exit /b
)
if errorlevel 1 (
 echo Install Node.js 22.4 or later and reopen this launcher.
 pause
 exit /b 1
)
set "scene=class"
if /i "%~1"=="room" set "scene=room"
if /i "%~1"=="classic" set "scene=classic"
docker compose up -d --pull never field || goto error
powershell.exe -NoProfile -Command "for($i=0;$i -lt 30;$i++){try{Invoke-RestMethod http://127.0.0.1:8790/health -TimeoutSec 2 -ErrorAction Stop | Out-Null;exit 0}catch{Start-Sleep 1}};exit 1"
if errorlevel 1 goto error

start "" "http://127.0.0.1:8790/studio/?scene=%scene%#live"
"%runtime%" SplatLab/src/usb.mjs || goto error
exit /b
:error
echo Check Docker Desktop and USB connection.
pause
