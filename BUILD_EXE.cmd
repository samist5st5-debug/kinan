@echo off
setlocal EnableExtensions
chcp 65001 >nul
title KINAN Browser - Local EXE Builder
rem Run from a temporary copy: updating the source below may replace this very file, and cmd reads a
rem script line by line from disk while it runs.
if /i "%~1"=="--run" goto :running
set "KINAN_BUILD_COPY=%TEMP%\kinan-build-%RANDOM%%RANDOM%.cmd"
copy /y "%~f0" "%KINAN_BUILD_COPY%" >nul
call "%KINAN_BUILD_COPY%" --run "%~dp0."
set "KINAN_BUILD_EXIT=%errorlevel%"
del "%KINAN_BUILD_COPY%" >nul 2>&1
exit /b %KINAN_BUILD_EXIT%
:running
cd /d "%~2"
echo.
echo =========================================================
echo   KINAN Browser - Build Windows EXE on this computer
echo =========================================================
echo   Project: %CD%
echo   Output:  %CD%\dist
echo.
if not exist "package.json" (
  echo [ERROR] package.json is missing. Extract the FULL project first.
  goto :failed
)
if not exist "package-lock.json" (
  echo [ERROR] package-lock.json missing. Download the FULL source from GitHub.
  goto :failed
)

rem ---------------------------------------------------------------------------------------------------
rem Tools. A folder downloaded from GitHub as a ZIP on a fresh PC usually lacks some of them; each is
rem checked here, before the long build, and the missing ones are offered through winget.
rem ---------------------------------------------------------------------------------------------------
echo [1/5] Checking Node.js, npm and the other tools this build needs...
where winget.exe >nul 2>&1
if errorlevel 1 (set "KINAN_WINGET=") else (set "KINAN_WINGET=1")

rem Node.js 22 or newer.
where node.exe >nul 2>&1
if errorlevel 1 goto :need_node
where npm.cmd >nul 2>&1
if errorlevel 1 goto :need_node
node.exe -e "process.exit(+process.versions.node.split('.')[0]>=22?0:1)"
if errorlevel 1 goto :need_node
goto :node_ok
:need_node
echo   Node.js 22 or newer is required ^(Node.js 24 LTS recommended^).
call :offer "OpenJS.NodeJS.LTS" "Node.js LTS"
if errorlevel 1 goto :failed
set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node.exe >nul 2>&1
if errorlevel 1 goto :reopen
:node_ok
for /f "usebackq delims=" %%v in (`node.exe --version`) do echo   Node.js %%v

rem Git: npm fetches KINAN's Electron ^(castlabs, with Widevine^) from GitHub with git.
where git.exe >nul 2>&1
if not errorlevel 1 goto :git_ok
echo   Git is required: npm downloads KINAN's Electron from GitHub with it.
call :offer "Git.Git" "Git"
if errorlevel 1 goto :failed
set "PATH=%ProgramFiles%\Git\cmd;%PATH%"
where git.exe >nul 2>&1
if errorlevel 1 goto :reopen
:git_ok
for /f "usebackq delims=" %%v in (`git.exe --version`) do echo   %%v

rem .NET Framework C# compiler: reminder agent, snap helper and VPN broker. Part of Windows 10/11.
if exist "%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" goto :csc_ok
echo   [ERROR] The .NET Framework 4.8 C# compiler is missing:
echo   %WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe
echo   Turn on .NET Framework 4.8 in "Turn Windows features on or off" and run this again.
goto :failed
:csc_ok
echo   .NET Framework C# compiler found.

rem Visual Studio C++ Build Tools: the installer's native pages ^(kinan-setup-ui.dll^).
set "KINAN_VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
call :find_vc
if defined KINAN_VC goto :vc_ok
echo   Visual Studio C++ Build Tools are required for the installer pages ^(about 3 GB^).
if not defined KINAN_WINGET goto :vc_manual
choice /c YN /m "  Install them now with winget"
if errorlevel 2 goto :vc_manual
winget.exe install --id Microsoft.VisualStudio.2022.BuildTools -e --source winget --accept-package-agreements --accept-source-agreements --override "--passive --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
call :find_vc
if defined KINAN_VC goto :vc_ok
:vc_manual
echo   [ERROR] Install "Build Tools for Visual Studio 2022" with "Desktop development with C++":
echo   https://visualstudio.microsoft.com/visual-cpp-build-tools/
goto :failed
:vc_ok
echo   Visual Studio C++ tools found.

rem Python 3 with castlabs-evs: signs Electron for streaming ^(Netflix and similar^). A build on this PC
rem without a valid EVS login fails at the very end by design, so the login is checked now.
set "KINAN_PY="
rem EVS_PYTHON set by hand: the full path of a python.exe that has castlabs-evs.
if defined EVS_PYTHON goto :py_have
py.exe -3 --version >nul 2>&1
if not errorlevel 1 set "KINAN_PY=py.exe -3"
if defined KINAN_PY goto :py_found
python.exe -c "import sys;sys.exit(0 if sys.version_info[0]==3 else 1)" >nul 2>&1
if not errorlevel 1 set "KINAN_PY=python.exe"
if defined KINAN_PY goto :py_found
echo   Python 3 is required for the streaming signature ^(castlabs EVS^).
call :offer "Python.Python.3.12" "Python 3.12"
if errorlevel 1 goto :failed
py.exe -3 --version >nul 2>&1
if errorlevel 1 goto :reopen
set "KINAN_PY=py.exe -3"
:py_found
for /f "usebackq delims=" %%p in (`%KINAN_PY% -c "import sys;print(sys.executable)"`) do set "EVS_PYTHON=%%p"
:py_have
echo   Python: %EVS_PYTHON%
"%EVS_PYTHON%" -m castlabs_evs.vmp --version >nul 2>&1
if not errorlevel 1 goto :evs_ok
echo   Installing castlabs-evs...
"%EVS_PYTHON%" -m pip install --user --upgrade castlabs-evs
"%EVS_PYTHON%" -m castlabs_evs.vmp --version >nul 2>&1
if errorlevel 1 (
  echo   [ERROR] castlabs-evs could not be installed with pip.
  goto :failed
)
:evs_ok
"%EVS_PYTHON%" -m castlabs_evs.account -n refresh >nul 2>&1
if not errorlevel 1 goto :evs_login_ok
echo.
echo   The castlabs EVS login is missing or expired. Enter your EVS account name and password.
echo   No account yet? Close this window and run:  py -3 -m castlabs_evs.account signup
"%EVS_PYTHON%" -m castlabs_evs.account reauth
"%EVS_PYTHON%" -m castlabs_evs.account -n refresh >nul 2>&1
if errorlevel 1 (
  echo   [ERROR] EVS login failed. Without it the EXE cannot play Netflix and similar services.
  goto :failed
)
:evs_login_ok
echo   castlabs EVS login is valid.
echo.

echo       Updating the source and closing KINAN copies that lock its files...
rem Any program started from this folder (KINAN or Electron run from source, the unpacked build) holds
rem files that npm and the packager must replace: close them first.
powershell.exe -NoProfile -NonInteractive -Command "$root=(Resolve-Path '.').Path; Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($root,[StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Write-Host ('  closing ' + $_.ProcessName); Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }"
rem A ZIP downloaded from GitHub marks every file as coming from the internet: clear that mark ^(not in
rem node_modules, which npm writes itself^), so Windows lets the build run the project's scripts and tools.
powershell.exe -NoProfile -NonInteractive -Command "Get-ChildItem -LiteralPath '.' -Force | Where-Object { $_.Name -ne 'node_modules' -and $_.Name -ne '.git' } | ForEach-Object { if ($_.PSIsContainer) { Get-ChildItem -LiteralPath $_.FullName -Recurse -File -Force -ErrorAction SilentlyContinue } else { $_ } } | Unblock-File -ErrorAction SilentlyContinue"
if not exist ".git" goto :not_clone
git.exe fetch origin main
git.exe merge --ff-only origin/main
if errorlevel 1 echo   [WARNING] Could not fast-forward to GitHub main ^(local changes?^). Building the local source.
goto :source_ready
:not_clone
echo   Not a Git clone ^(ZIP from GitHub^): building the source as it is in this folder.
:source_ready
for /f "usebackq delims=" %%v in (`node.exe -p "require('./package.json').version"`) do echo   Source version: %%v
echo.

echo [2/5] Installing project dependencies ^(exactly as locked^)...
rem The lock records Electron as git+ssh://git@github.com/..., which needs an SSH key registered on
rem GitHub. Fetch it over HTTPS instead: set for npm in this window only ^(after the source update, so a
rem clone's own SSH remote is untouched^); the user's Git settings stay as they are.
set "GIT_CONFIG_COUNT=2"
set "GIT_CONFIG_KEY_0=url.https://github.com/.insteadOf"
set "GIT_CONFIG_VALUE_0=ssh://git@github.com/"
set "GIT_CONFIG_KEY_1=url.https://github.com/.insteadOf"
set "GIT_CONFIG_VALUE_1=git@github.com:"
set "GIT_TERMINAL_PROMPT=0"
call npm.cmd ci --no-audit --no-fund
if not errorlevel 1 goto :deps_ok
rem A file locked a moment ago (antivirus scan, a closing process): clear node_modules and try once more.
echo   Retrying after clearing node_modules...
timeout /t 5 /nobreak >nul
if exist "node_modules" rmdir /s /q "node_modules"
call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto :failed
:deps_ok
echo.

echo [3/5] Checking source files...
call npm.cmd run check
if errorlevel 1 goto :failed
echo.

echo [4/5] Building Windows Installer + Portable EXE...
set "CSC_IDENTITY_AUTO_DISCOVERY=false"
set "CI="
call npm.cmd run dist
if errorlevel 1 goto :failed
echo.

echo [5/5] Scanning BOTH Windows executables with Defender and creating SHA256SUMS...
node.exe "%CD%\scripts\verify-windows-build.js"
if errorlevel 1 (
  echo [UNVERIFIED] Build files exist, but security verification did not pass.
  echo Do not run or distribute these executables until security checks succeed.
  goto :failed
)
echo.
echo =========================================================
echo   SUCCESS: KINAN Browser EXE files are in:
echo   %CD%\dist
echo =========================================================
echo.
dir /b "dist\*.exe"
echo.
start "" "%CD%\dist"
pause
exit /b 0

rem call :offer <winget id> <name>: install a missing tool with winget after asking; errorlevel 1 when not.
:offer
if not defined KINAN_WINGET goto :offer_manual
choice /c YN /m "  Install %~2 now with winget"
if errorlevel 2 goto :offer_manual
winget.exe install --id %~1 -e --source winget --accept-package-agreements --accept-source-agreements
if errorlevel 1 goto :offer_manual
exit /b 0
:offer_manual
echo   [ERROR] Install %~2 ^(winget id %~1^), then run this again.
exit /b 1

rem call :find_vc: KINAN_VC is set when vswhere finds the x86/x64 C++ tools.
:find_vc
set "KINAN_VC="
if not exist "%KINAN_VSWHERE%" exit /b 0
for /f "usebackq delims=" %%i in (`call "%KINAN_VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "KINAN_VC=%%i"
exit /b 0

:reopen
echo.
echo   Installed. Close this window and run BUILD.bat again so Windows picks up the new tool.
pause
exit /b 1

:failed
echo.
echo [FAILED] Local build failed. Read the error above.
echo   No EXE was uploaded to GitHub.
echo   Send the error text or screenshot for troubleshooting.
echo.
pause
exit /b 1
