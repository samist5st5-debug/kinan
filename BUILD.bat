@echo off
rem KINAN Browser - convenient double-click entry point for local Windows EXE builds.
call "%~dp0BUILD_EXE.cmd"
exit /b %errorlevel%
