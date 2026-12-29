; Pinned electron-builder 26.17.0 installer entry point. Only page routing is replaced.
Var newStartMenuLink
Var oldStartMenuLink
Var newDesktopLink
Var oldDesktopLink
Var oldShortcutName
Var oldMenuDirectory

!include "common.nsh"
!include "MUI2.nsh"
!include "multiUser.nsh"
!include "allowOnlyOneInstallerInstance.nsh"
; Both halves use KINAN's exact-path native check. The stock wrapper declares
; installer-only PowerShell variables on every expansion and cannot be shared
; by installer and remover in one compile.
!macroundef CHECK_APP_RUNNING
!macro CHECK_APP_RUNNING
  !insertmacro customCheckAppRunning
!macroend
ShowUninstDetails nevershow
; Without this, Windows bitmap-scales the whole setup window on 125%+ displays
; (blurry, oversized text). setup-ui.cpp already lays out at the real DPI.
ManifestDPIAware true

!ifdef BUILD_UNINSTALLER
  !ifmacrodef customUnInstallSection
    !define MUI_COMPONENTSPAGE_NODESC
    !insertmacro MUI_UNPAGE_COMPONENTS
  !endif
!endif

!ifdef INSTALL_MODE_PER_ALL_USERS
  !ifdef BUILD_UNINSTALLER
    RequestExecutionLevel user
  !else
    RequestExecutionLevel admin
  !endif
!else
  RequestExecutionLevel user
!endif

!ifdef BUILD_UNINSTALLER
  SilentInstall silent
!else
  Var appExe
  Var launchLink
!endif

!ifdef ONE_CLICK
  !include "oneClick.nsh"
!else
  !include "${PROJECT_DIR}\windows\installer\pages.nsh"
!endif

!ifndef BUILD_UNINSTALLER
  ; A custom script is compiled once by electron-builder. Include the branded
  ; remover pages (setup's native design) so WriteUninstaller emits them.
  !include "${PROJECT_DIR}\windows\installer\unpages.nsh"
!endif

!insertmacro addLangs

!ifmacrodef customHeader
  !insertmacro customHeader
!endif

Function .onInit
  Call setInstallSectionSpaceRequired

  ; SetOutPath creates its directory. Defer it to the install section so
  ; cancelling Welcome/Options leaves the requested destination untouched.
  ${LogSet} on

  !ifmacrodef preInit
    !insertmacro preInit
  !endif

  !ifdef DISPLAY_LANG_SELECTOR
    !insertmacro MUI_LANGDLL_DISPLAY
  !endif

  !ifdef BUILD_UNINSTALLER
    WriteUninstaller "${UNINSTALLER_OUT_FILE}"
    !insertmacro quitSuccess
  !else
    !insertmacro check64BitAndSetRegView

    !ifdef ONE_CLICK
      !insertmacro ALLOW_ONLY_ONE_INSTALLER_INSTANCE
    !else
      ${IfNot} ${UAC_IsInnerInstance}
        !insertmacro ALLOW_ONLY_ONE_INSTALLER_INSTANCE
      ${EndIf}
    !endif

    !insertmacro initMultiUser

    !ifmacrodef customInit
      !insertmacro customInit
    !endif

    !ifmacrodef addLicenseFiles
      InitPluginsDir
      !insertmacro addLicenseFiles
    !endif
  !endif
FunctionEnd

!ifndef BUILD_UNINSTALLER
  !include "installUtil.nsh"
!endif

Section "install" INSTALL_SECTION_ID
  !ifndef BUILD_UNINSTALLER
    # If we're running a silent upgrade of a per-machine installation, elevate so extracting the new app will succeed.
    # For a non-silent install, the elevation will be triggered when the install mode is selected in the UI,
    # but that won't be executed when silent.
    !ifndef INSTALL_MODE_PER_ALL_USERS
      !ifndef ONE_CLICK
          ${if} $hasPerMachineInstallation == "1" # set in onInit by initMultiUser
          ${if} ${Silent}
          ${orIf} ${isUpdated}
            ${ifNot} ${UAC_IsAdmin}
              # An in-app update closes KINAN after starting this: wait for it here, before elevating.
              ${if} ${isUpdated}
                !insertmacro kinanWaitBeforeElevation
              ${endIf}
              ShowWindow $HWNDPARENT ${SW_HIDE}
              !insertmacro UAC_RunElevated
              ${Switch} $0
                ${Case} 0
                  ${Break}
                ${Case} 1223 ;user aborted
                  ${Break}
                ${Default}
                  MessageBox mb_IconStop|mb_TopMost|mb_SetForeground "Unable to elevate, error $0"
                  ${Break}
              ${EndSwitch}
              Quit
            ${else}
              !insertmacro setInstallModePerAllUsers
            ${endIf}
          ${endIf}
          ${endIf}
      !endif
    !endif
    !include "${PROJECT_DIR}\windows\installer\installSection.nsh"
  !endif
SectionEnd

Function setInstallSectionSpaceRequired
  !insertmacro setSpaceRequired ${INSTALL_SECTION_ID}
FunctionEnd

!ifndef BUILD_UNINSTALLER
  !define BUILD_UNINSTALLER
!endif
!include "uninstaller.nsh"
