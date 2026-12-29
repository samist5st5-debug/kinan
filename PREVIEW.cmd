@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title KINAN Browser - Local Preview
if not exist "package.json" (
  echo package.json not found. Extract the whole project.
  pause
  exit /b 1
)
where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo Node.js/npm is missing from PATH.
  pause
  exit /b 1
)
if not exist "package-lock.json" (
  echo [ERROR] package-lock.json missing. Download the FULL approved source release.
  goto :failed
)
echo Installing exact approved versions from lockfile...
call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto :failed
echo Starting KINAN Browser preview...
call npm.cmd start
if errorlevel 1 goto :failed
exit /b 0
:failed
echo Preview failed. Check error output above.
pause
exit /b 1
