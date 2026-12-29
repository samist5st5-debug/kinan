!macro kinanUninstallCleanup
  ; A desktop-reminder agent an earlier version left (reminders and tasks are removed) loses its login entry; setup
  ; already sent it its stop signal (customCheckAppRunning). The task data stays in the user profile, untouched.
  ${ifNot} ${isUpdated}
  ; The broker removes only KINAN's own tunnel services and protected engine.
  ${If} ${FileExists} "$INSTDIR\resources\vpn\KINAN VPN Broker.exe"
    kinan_vpn_cleanup:
    StrCpy $0 1 ; a broker that cannot start at all (blocked, no .NET) leaves $0 unchanged: count it as a failure
    ExecWait '"$INSTDIR\resources\vpn\KINAN VPN Broker.exe" --cleanup' $0
    ; Cleanup needs admin rights. If it fails (UAC declined, a service did not stop) the user may retry or
    ; remove KINAN anyway; it must never make uninstalling impossible. Silent removal keeps stopping.
    ${If} $0 != 0
      MessageBox MB_ABORTRETRYIGNORE|MB_ICONEXCLAMATION "$(KVpnCleanupFailed)" /SD IDABORT IDRETRY kinan_vpn_cleanup IDIGNORE kinan_vpn_cleanup_done
      Abort
    ${EndIf}
    kinan_vpn_cleanup_done:
  ${EndIf}
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "KINANReminder"
  ; Clear installer-owned choices on confirmed removal, before files disappear.
  ; Updates retain the choices already read by the new installer's KInit.
  DeleteRegValue SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" KinanDesktop
  DeleteRegValue SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" KinanStart
  DeleteRegValue SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" KinanUsageConsent
  DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "KINAN Browser"
  DeleteRegKey SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\KINANBrowserHTML"
  ; The types' "Open with" entries and the program entry (customInstall); the Capabilities key went with its parent above.
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.htm\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.html\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.shtml\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.xht\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.xhtml\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.pdf\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.svg\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.webp\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.mht\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.mhtml\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.png\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.jpg\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.jpeg\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.jfif\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.gif\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.bmp\OpenWithProgids" "KINANBrowserHTML"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
  System::Call 'shell32::SHChangeNotify(i 0x8000000,i 0,p 0,p 0)'
  ${endIf}
!macroend

!macro customInit
  Call KInit
!macroend

!macro kinanRemoveUserData
  ; Offered on the remover's confirm page only, off by default: the same three folders the builder's
  ; --delete-app-data removes. Never on an update or a silent removal ($KUnData is 1 only when chosen).
  ${If} $KUnData == 1
  ${AndIfNot} ${isUpdated}
  ${AndIfNot} ${Silent}
    ; Electron keeps user data per user, also for an all-users installation.
    ${if} $installMode == "all"
      SetShellVarContext current
    ${endif}
    RMDir /r "$APPDATA\${APP_FILENAME}"
    !ifdef APP_PRODUCT_FILENAME
      RMDir /r "$APPDATA\${APP_PRODUCT_FILENAME}"
    !endif
    !ifdef APP_PACKAGE_NAME
      RMDir /r "$APPDATA\${APP_PACKAGE_NAME}"
    !endif
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endif}
  ${EndIf}
!macroend

!macro customUnInstall
  ; Cleanup runs after the user confirms removal, never merely on opening the
  ; remover or cancelling its confirm page.
  !insertmacro kinanUninstallCleanup
  !ifdef KINAN_REMOVER_PAGES
    ; Remover progress steps (windows/installer/unpages.nsh); silent removal draws nothing.
    ${IfNot} ${Silent}
      !insertmacro KNative Phase '(i 2)'
    ${EndIf}
  !endif
  ; These links are option-controlled, so the builder's fixed shortcut flags
  ; intentionally skip them. Remove only KINAN's links on a real uninstall.
  ${ifNot} ${isKeepShortcuts}
    WinShell::UninstShortcut "$oldDesktopLink"
    Delete "$oldDesktopLink"
    WinShell::UninstShortcut "$oldStartMenuLink"
    Delete "$oldStartMenuLink"
  ${endIf}
  !ifdef KINAN_REMOVER_PAGES
    ${IfNot} ${Silent}
      !insertmacro KNative Phase '(i 3)'
    ${EndIf}
    !insertmacro kinanRemoveUserData
  !endif
!macroend

!macro customCheckAppRunning
  InitPluginsDir
  ; Interactive setup already loaded this DLL in KInit. Re-extracting a loaded
  ; module fails with a Windows sharing violation and blocks the install thread.
  ; Silent installs and the remover still extract their own private copy.
  ${IfNot} ${FileExists} "$PLUGINSDIR\kinan-setup-ui.dll"
    File /oname=$PLUGINSDIR\kinan-setup-ui.dll "${PROJECT_DIR}\build\installer\kinan-setup-ui.dll"
  ${EndIf}
  ; A desktop-reminder agent left by an earlier version may still run (reminders and tasks are removed): ask it to
  ; stop with its own signal. KINAN itself retires it for good on its next start (legacy-reminder-cleanup.js).
  !insertmacro KNative StopReminderAgent '() i.r0'
  ${If} $0 != 0
    Sleep 1500
  ${EndIf}
  ; Any KINAN program still running from this folder (the browser, a browser left running without a window,
  ; the reminder window, the VPN engine): setup offers to close it. Yes asks KINAN itself to quit (it saves
  ; its session and may ask about running downloads); setup ends what is left only if the user then chooses
  ; to, and only inside this folder. Silent runs keep quitting.
  ; An in-app update starts this installer first and closes KINAN after it, so a silent update usually begins
  ; while KINAN is still shutting down. Give it time to finish, and never answer the silent question with "no":
  ; that quit the update and left the old version in place without a word (0.9.75). Updates go straight to
  ; asking KINAN to quit and then ending what is left in this folder.
  ${If} ${isUpdated}
    !insertmacro KNative WaitAppExit '(w "$INSTDIR",i 30000) i.r0'
  ${EndIf}
  kinan_check_running:
    !insertmacro KNative AppRunning '(w "$INSTDIR") i.r0'
    ${If} $0 != 0
      ${If} ${isUpdated}
        Goto kinan_close_browser
      ${EndIf}
      MessageBox MB_YESNO|MB_ICONEXCLAMATION "$(KAppRunning)" /SD IDNO IDYES kinan_close_browser
      Quit
      kinan_close_browser:
      ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
        Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --kinan-quit'
      ${EndIf}
      !insertmacro KNative WaitAppExit '(w "$INSTDIR",i 15000) i.r0'
      ${If} $0 != 0
        ${If} ${isUpdated}
          Goto kinan_end_browser
        ${EndIf}
        MessageBox MB_YESNO|MB_ICONEXCLAMATION "$(KAppStillRunning)" /SD IDNO IDYES kinan_end_browser
        Quit
        kinan_end_browser:
        !insertmacro KNative EndApp '(w "$INSTDIR") i.r0'
      ${EndIf}
      Goto kinan_check_running
    ${EndIf}
!macroend

!macro kinanWaitBeforeElevation
  ; A silent per-machine update elevates a second copy and quits. Wait for KINAN here, before elevating, so the
  ; elevated copy finds its files free. No labels: customCheckAppRunning runs again in the same section.
  InitPluginsDir
  ${IfNot} ${FileExists} "$PLUGINSDIR\kinan-setup-ui.dll"
    File /oname=$PLUGINSDIR\kinan-setup-ui.dll "${PROJECT_DIR}\build\installer\kinan-setup-ui.dll"
  ${EndIf}
  !insertmacro KNative WaitAppExit '(w "$INSTDIR",i 30000) i.r0'
  ${If} $0 != 0
  ${AndIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --kinan-quit'
    !insertmacro KNative WaitAppExit '(w "$INSTDIR",i 15000) i.r0'
  ${EndIf}
!macroend

!macro customFiles_x64
  !insertmacro KNative Phase '(i 2)'
!macroend

!macro customInstall
  ; Register capabilities; Windows owns UserChoice and always asks the user.
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser" "" "KINAN Browser"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities" "ApplicationName" "KINAN Browser"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities" "ApplicationDescription" "KINAN Browser"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities" "ApplicationIcon" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\shell\open\command" "" '$\"$appExe$\"'
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities\URLAssociations" "http" "KINANBrowserHTML"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities\URLAssociations" "https" "KINANBrowserHTML"
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "KINAN Browser" "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities"
  WriteRegStr SHELL_CONTEXT "Software\Classes\KINANBrowserHTML" "" "KINAN Browser HTML"
  WriteRegStr SHELL_CONTEXT "Software\Classes\KINANBrowserHTML" "URL Protocol" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\KINANBrowserHTML\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\KINANBrowserHTML\shell\open\command" "" '$\"$appExe$\" $\"%1$\"'
  ; Files Chrome opens (its FileAssociations, plus saved .mht/.mhtml pages): KINAN is offered for them in Default apps and
  ; in "Open with", as Chrome is; Windows keeps the user's choice, so no type's default is written here. The program
  ; entry lists the wider set it shows (pictures, text, sound, video) for "Choose another app" (scripts/file-associations-qa.js).
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities\FileAssociations" ".htm" "KINANBrowserHTML"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities\FileAssociations" ".html" "KINANBrowserHTML"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities\FileAssociations" ".shtml" "KINANBrowserHTML"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities\FileAssociations" ".xht" "KINANBrowserHTML"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities\FileAssociations" ".xhtml" "KINANBrowserHTML"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities\FileAssociations" ".pdf" "KINANBrowserHTML"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities\FileAssociations" ".svg" "KINANBrowserHTML"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities\FileAssociations" ".webp" "KINANBrowserHTML"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities\FileAssociations" ".mht" "KINANBrowserHTML"
  WriteRegStr SHELL_CONTEXT "Software\Clients\StartMenuInternet\KINAN Browser\Capabilities\FileAssociations" ".mhtml" "KINANBrowserHTML"
  WriteRegStr SHELL_CONTEXT "Software\Classes\.htm\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.html\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.shtml\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.xht\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.xhtml\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.pdf\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.svg\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.webp\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.mht\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.mhtml\OpenWithProgids" "KINANBrowserHTML" ""
  ; Pictures (owner 2026-12-12): «Open with» lists KINAN, which opens them in its picture editor (electron/main.js
  ; openInEditors). Only an entry in the list: the default program of the type is never touched.
  WriteRegStr SHELL_CONTEXT "Software\Classes\.png\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.jpg\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.jpeg\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.jfif\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.gif\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.bmp\OpenWithProgids" "KINANBrowserHTML" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "KINAN Browser"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '$\"$appExe$\" $\"%1$\"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".htm" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".html" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".shtml" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".xht" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".xhtml" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".pdf" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".svg" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".webp" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".mht" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".mhtml" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".png" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".jpg" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".jpeg" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".jfif" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".gif" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".bmp" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".ico" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".avif" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".txt" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".json" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".xml" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".mp4" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".webm" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".ogg" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".ogv" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".mp3" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".wav" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".m4a" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".opus" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".flac" ""
  !insertmacro KNative Phase '(i 3)'
  ; Choices apply on explicit installs; silent upgrades keep previous choices.
  ${If} $KDesktop == 1
    CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0
    WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  ${Else}
    Delete "$newDesktopLink"
  ${EndIf}
  ${If} $KStart == 1
    CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0
    WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
  ${Else}
    Delete "$newStartMenuLink"
  ${EndIf}
  !insertmacro KNative Phase '(i 4)'
  ; A KINAN shortcut pinned to the taskbar keeps the icon (and target) it was pinned with, so an older logo
  ; stayed after updates. Rewrite KINAN's own pinned shortcuts, in place so they stay pinned, to this
  ; installation's program, icon and app identity. The user's profile folder is read from the environment
  ; so a per-machine install still reaches the user's own taskbar.
  ReadEnvStr $R6 APPDATA
  ${If} $R6 != ""
    StrCpy $R6 "$R6\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"
    FindFirst $R7 $R8 "$R6\KINAN Browser*.lnk"
    ${DoWhile} $R8 != ""
      CreateShortCut "$R6\$R8" "$appExe" "" "$appExe" 0
      WinShell::SetLnkAUMI "$R6\$R8" "${APP_ID}"
      FindNext $R7 $R8
    ${Loop}
    FindClose $R7
  ${EndIf}
  WriteRegDWORD SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" KinanDesktop $KDesktop
  WriteRegDWORD SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" KinanStart $KStart
  ; Setups up to 0.9.169 saved an opt-in switch that nothing ever read. Remove what they left, also when the
  ; previous remover kept it (updates keep installer-owned choices), so no stale value outlives the switch.
  DeleteRegValue SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" KinanUsageConsent
  DeleteINIStr "$INSTDIR\kinan-install.ini" "KINAN" "AnonymousUsageData"
  ClearErrors
  WriteINIStr "$INSTDIR\kinan-install.ini" "KINAN" "DesktopShortcut" "$KDesktop"
  WriteINIStr "$INSTDIR\kinan-install.ini" "KINAN" "StartMenuShortcut" "$KStart"
  System::Call 'shell32::SHChangeNotify(i 0x8000000,i 0,p 0,p 0)'
!macroend
; Resolve the private DLL explicitly. This also works with the pinned legacy
; System plug-in without relying on version-dependent module-path parsing.
!macro KNative NAME PARAMETERS
  System::Call 'kernel32::GetModuleHandleW(w "$PLUGINSDIR\kinan-setup-ui.dll") p.r9'
  ${If} $9 == 0
    System::Call 'kernel32::LoadLibraryW(w "$PLUGINSDIR\kinan-setup-ui.dll") p.r9'
  ${EndIf}
  System::Call 'kernel32::GetProcAddress(p r9,m "${NAME}") p.r8'
  ${If} $8 == 0
    MessageBox MB_OK|MB_ICONSTOP "$(KNativeLoadFailed)" /SD IDOK
    Quit
  ${EndIf}
  System::Call `::$8${PARAMETERS} ? c`
!macroend
