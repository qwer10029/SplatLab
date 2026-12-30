@echo off
setlocal
cd /d "%~dp0"
call "..\tools\find-node.cmd" 20 0
if /i "%~1"=="--check" (
  if errorlevel 1 exit /b 1
  "%runtime%" --version
  exit /b
)
if errorlevel 1 (
  echo Node.js is unavailable. Opening the no-install replay.
  start "" "%~dp0index.html"
  exit /b
)
"%runtime%" serve.mjs --open
if errorlevel 1 pause
