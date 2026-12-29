@echo off
setlocal EnableExtensions
chcp 65001 >nul
title KINAN Browser - Local Gate
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js is not on PATH. Install Node.js 24 and reopen this window.
  pause
  exit /b 1
)
if not exist "node_modules\electron\package.json" (
  echo Install dependencies first with npm ci or run BUILD_EXE.cmd.
  pause
  exit /b 1
)
echo Checks the source on this computer. Builds no installer, installs and publishes nothing.
echo Test windows open and close on their own: leave the keyboard and mouse alone until the end.
echo.
node scripts\local-gate.js
set "KINAN_GATE_EXIT=%errorlevel%"
if exist "build\local-gate\SUMMARY.ar.txt" start "" notepad.exe "build\local-gate\SUMMARY.ar.txt"
pause
exit /b %KINAN_GATE_EXIT%
