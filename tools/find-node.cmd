@echo off
rem Call from a launcher with SETLOCAL. An optional node.local.txt stays off Git.
set "runtime=node.exe"
if defined SPLATLAB_NODE set "runtime=%SPLATLAB_NODE%"
call :compatible %1 %2 && exit /b 0
if not exist "%~dp0node.local.txt" exit /b 1
set /p "runtime="<"%~dp0node.local.txt"
call :compatible %1 %2
exit /b %errorlevel%

:compatible
"%runtime%" -e "const [m,n]=process.versions.node.split('.').map(Number);process.exit(m>%1 || (m===%1 && n>=%2) ? 0 : 1)" >nul 2>&1
exit /b %errorlevel%
