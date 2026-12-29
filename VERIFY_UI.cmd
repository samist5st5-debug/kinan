@echo off
setlocal EnableExtensions
cd /d "%~dp0"
if not exist "node_modules\.bin\electron.cmd" (
  echo Install dependencies first with npm ci or run BUILD_EXE.cmd.
  pause
  exit /b 1
)
call node_modules\.bin\electron.cmd scripts\browser-regression-runtime.js
if errorlevel 1 (
  echo Native UI verification failed. Send the error above.
  pause
  exit /b 1
)
call node_modules\.bin\electron.cmd scripts\locale-mirror-runtime.js
if errorlevel 1 (
  echo Arabic/English mirror verification failed. Send the error above.
  pause
  exit /b 1
)
for %%T in (floating-browser-runtime floating-navigation-runtime floating-tools-runtime floating-launch-runtime floating-reliability-runtime) do (
  call node_modules\.bin\electron.cmd scripts\%%T.js
  if errorlevel 1 (
    echo Floating verification failed at %%T. Send the error above.
    pause
    exit /b 1
  )
)
node scripts\build-translation.js
if errorlevel 1 (
  echo Translation component download failed. Send the error above.
  pause
  exit /b 1
)
call node_modules\.bin\electron.cmd scripts\translation-runtime.js
if errorlevel 1 (
  echo On-device translation verification failed. Send the error above.
  pause
  exit /b 1
)
node scripts\verify-reliability.js --physical-pointer
if errorlevel 1 exit /b 1
node scripts\login-session-qa.js
if errorlevel 1 (
  echo Login session restart verification failed.
  pause
  exit /b 1
)
echo Native UI, on-device translation and login restart verification passed using isolated temporary profiles.
pause
