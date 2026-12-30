@echo off
setlocal
cd /d "%~dp0"
if /i "%~1"=="phone" goto phone
call "..\tools\find-node.cmd" 20 0
if errorlevel 1 goto python
if /i "%~1"=="--check" (
  "%runtime%" --version
  exit /b
)
if /i "%~1"=="bottle" goto bottle
rem Only reuse a running server when it serves this exact replay client.
"%runtime%" -e "fetch('http://127.0.0.1:8791/app.mjs',{redirect:'error',signal:AbortSignal.timeout(1500)}).then(r=>r.text()).then(s=>process.exit(s===require('node:fs').readFileSync('src/app.mjs','utf8')?0:1)).catch(()=>process.exit(1))" >nul 2>&1
if not errorlevel 1 (
  start "" "http://127.0.0.1:8791/"
  exit /b 0
)
"%runtime%" src/serve.mjs --open
if errorlevel 1 goto python
exit /b 0

:python
if /i "%~1"=="bottle" goto missing
set "flag=--open"
if /i "%~1"=="--check" set "flag=--check"
py.exe -3 -c "import sys;sys.exit(sys.version_info < (3,9))" >nul 2>&1
if not errorlevel 1 (
  py.exe -3 "..\tools\serve.py" %flag%
  goto finish
)
python.exe -c "import sys;sys.exit(sys.version_info < (3,9))" >nul 2>&1
if errorlevel 1 goto missing
python.exe "..\tools\serve.py" %flag%
:finish
if not errorlevel 1 exit /b 0
if /i not "%~1"=="--check" pause
exit /b 1

:phone
call "..\tools\find-node.cmd" 22 4
if errorlevel 1 (
  echo Phone replay needs Node.js 22.4+ and adb.
  exit /b 1
)
"%runtime%" src/usb.mjs --replay
exit /b %errorlevel%

:bottle
if not exist "..\local\video-174104-up\demo-poses.json" (
  echo The legacy dataset is not part of this download.
  exit /b 1
)
"%runtime%" src/serve.mjs --bottle --open
goto finish

:missing
echo Install Node.js 20+ or Python 3.9+, or download SplatLab-Offline.zip from
echo https://github.com/qwer10029/SplatLab/releases/latest
if /i not "%~1"=="--check" pause
exit /b 1
