!include "UAC.nsh"
!include "nsDialogs.nsh"

!ifdef BUILD_UNINSTALLER
  ; Keep electron-builder's upgrade/uninstall lifecycle and branded MUI remover.
  !include "assistedInstaller.nsh"
!else
!include "${PROJECT_DIR}\build\installer\initMultiUser.nsh"
Var KPage
Var KDesktop
Var KStart
Var KDefault
Var KLaunch
Var KDpi
Var KTheme
Var KSelectedDir
Var KNativeProgress
Var KPageNumber
Var KUpdate

; MUI generates the NSIS interface callbacks when languages are inserted.
; Extend those callbacks instead of declaring duplicate .onGUIInit/.onUserAbort.
!define MUI_CUSTOMFUNCTION_GUIINIT KGuiInit
!define MUI_CUSTOMFUNCTION_ABORT KUserAbort

; One ready page (path, shortcuts, default browser) followed by
; the real NSIS progress page and the completion page.
Page custom KReady KReadyLeave
; MUI owns the real NSIS progress page and its language initialization.
; Native drawing reads that control; it never advances a simulated counter.
!define MUI_PAGE_CUSTOMFUNCTION_PRE KProgressPre
!define MUI_PAGE_CUSTOMFUNCTION_SHOW KProgressShow
!insertmacro MUI_PAGE_INSTFILES
Page custom KDone KDoneLeave

Function KInit
  InitPluginsDir
  ; An update is never silent: with nothing on screen KINAN was reopened mid-install and nothing was installed
  ; (0.9.161 -> 0.9.162). Decided here so an installed KINAN that still passes /S gets the window too.
  StrCpy $KUpdate 0
  ${If} ${isUpdated}
    StrCpy $KUpdate 1
    SetSilent normal
  ${EndIf}
  File /oname=$PLUGINSDIR\kinan-setup-ui.dll "${PROJECT_DIR}\build\installer\kinan-setup-ui.dll"
  ; Static Alexandria weights under a private family name. GDI garbles the
  ; variable font's default (400) instance, and a system "Alexandria" can clash.
  CreateDirectory "$PLUGINSDIR\kfonts"
  File /oname=$PLUGINSDIR\kfonts\KINANSetup-300.ttf "${PROJECT_DIR}\windows\installer\fonts\KINANSetup-300.ttf"
  File /oname=$PLUGINSDIR\kfonts\KINANSetup-400.ttf "${PROJECT_DIR}\windows\installer\fonts\KINANSetup-400.ttf"
  File /oname=$PLUGINSDIR\kfonts\KINANSetup-500.ttf "${PROJECT_DIR}\windows\installer\fonts\KINANSetup-500.ttf"
  File /oname=$PLUGINSDIR\kfonts\KINANSetup-600.ttf "${PROJECT_DIR}\windows\installer\fonts\KINANSetup-600.ttf"
  System::Call 'kernel32::GetUserDefaultUILanguage() i.r0'
  IntOp $0 $0 & 0x3ff
  StrCpy $LANGUAGE 1033
  ${If} $0 == 1
    StrCpy $LANGUAGE 1025
  ${EndIf}
  ; Explicit language and theme switches are also used by the native UI QA harness.
  ${GetParameters} $0
  ${GetOptions} $0 "/LANGUAGE=" $1
  ${If} $1 == 1025
    StrCpy $LANGUAGE 1025
  ${ElseIf} $1 == 1033
    StrCpy $LANGUAGE 1033
  ${EndIf}
  StrCpy $KTheme -1
  ${GetOptions} $0 "/KTHEME=" $1
  ${If} $1 == "dark"
    StrCpy $KTheme 1
  ${ElseIf} $1 == "light"
    StrCpy $KTheme 0
  ${EndIf}
  StrCpy $KDesktop 1
  StrCpy $KStart 1
  StrCpy $KDefault 0
  StrCpy $KLaunch 1
  ; Read previous choices without creating anything before the user installs.
  ; ReadRegDWORD leaves an earlier error flag intact on success. A missing
  ; /LANGUAGE argument must not reset a saved DesktopShortcut=0 during updates.
  ClearErrors
  ReadRegDWORD $KDesktop SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" KinanDesktop
  ${If} ${Errors}
    StrCpy $KDesktop 1
  ${EndIf}
  ClearErrors
  ReadRegDWORD $KStart SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" KinanStart
  ${If} ${Errors}
    StrCpy $KStart 1
  ${EndIf}
  ClearErrors
  ${If} $hasPerUserInstallation == 0
  ${AndIf} $hasPerMachineInstallation == 0
    !insertmacro GetDParameter $0
    ${If} $0 == ""
      StrCpy $INSTDIR "$PROGRAMFILES64\KINAN Browser"
    ${EndIf}
  ${EndIf}
  ${If} ${UAC_IsInnerInstance}
    !insertmacro UAC_AsUser_GetGlobal $INSTDIR $INSTDIR
    !insertmacro UAC_AsUser_GetGlobal $KDesktop $KDesktop
    !insertmacro UAC_AsUser_GetGlobal $KStart $KStart
    !insertmacro UAC_AsUser_GetGlobal $KDefault $KDefault
    !insertmacro UAC_AsUser_GetGlobal $LANGUAGE $LANGUAGE
    !insertmacro setInstallModePerAllUsers
    ; Mode selection restores the old machine path; preserve the chosen path.
    !insertmacro UAC_AsUser_GetGlobal $INSTDIR $INSTDIR
  ${EndIf}
FunctionEnd

Function KGuiInit
  ; The custom Done page replaces MUI's finish page, whose GUIInit normally
  ; advances instfiles automatically. Never wait on a hidden native Next button.
  SetAutoClose true
  !insertmacro KNative Init '(p $HWNDPARENT,w "$PLUGINSDIR\kfonts") i.r0'
  StrCpy $KDpi $0
  !insertmacro KNative Theme '(i $KTheme)'
FunctionEnd

Function KRender
  !insertmacro KNative Render '(p $KPage,p $HWNDPARENT,i $LANGUAGE,i $KPageNumber,i $KUpdate,w "$INSTDIR")'
FunctionEnd

Function KReady
  ${If} ${UAC_IsInnerInstance}
    Abort
  ${EndIf}
  ${If} ${isUpdated}
    Abort
  ${EndIf}
  StrCpy $KPageNumber 1
  nsDialogs::Create 1018
  Pop $KPage
  Call KRender
  GetDlgItem $0 $KPage 2015
  SendMessage $0 ${WM_SETTEXT} 0 "STR:$INSTDIR"
  GetDlgItem $0 $KPage 2010
  SendMessage $0 ${BM_SETCHECK} $KDesktop 0
  GetDlgItem $0 $KPage 2011
  SendMessage $0 ${BM_SETCHECK} $KStart 0
  GetDlgItem $0 $KPage 2012
  SendMessage $0 ${BM_SETCHECK} $KDefault 0
  nsDialogs::Show
FunctionEnd

Function KReadyLeave
  GetDlgItem $0 $KPage 2015
  ${NSD_GetText} $0 $INSTDIR
  GetDlgItem $0 $KPage 2010
  SendMessage $0 ${BM_GETCHECK} 0 0 $KDesktop
  GetDlgItem $0 $KPage 2011
  SendMessage $0 ${BM_GETCHECK} 0 0 $KStart
  GetDlgItem $0 $KPage 2012
  SendMessage $0 ${BM_GETCHECK} 0 0 $KDefault
  SectionGetSize 0 $1
  !insertmacro KNative CheckTarget '(w "$INSTDIR",i r1) i.r0'
  ${If} $0 == -3
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(KInvalidFolder)"
    Abort
  ${ElseIf} $0 == -2
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(KNoSpace)"
    Abort
  ${ElseIf} $0 == 0
    ${IfNot} ${UAC_IsAdmin}
      ; The elevated copy of setup skips the builder's running-app check (inner instance), so KINAN's own
      ; "KINAN is open, close it?" check runs here, in this copy, before elevating.
      !insertmacro customCheckAppRunning
      ShowWindow $HWNDPARENT ${SW_HIDE}
      !insertmacro UAC_RunElevated
      ${If} $0 == 0
      ${AndIf} $1 == 1
        Quit
      ${EndIf}
      ShowWindow $HWNDPARENT ${SW_SHOW}
      Abort
    ${Else}
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(KFolderReadOnly)"
      Abort
    ${EndIf}
  ${EndIf}
  ${If} ${UAC_IsAdmin}
    ; Program Files installs must retain their all-users uninstall/elevation mode.
    StrLen $0 "$PROGRAMFILES64\"
    StrCpy $1 $INSTDIR $0
    ${If} $1 == "$PROGRAMFILES64\"
      StrCpy $KSelectedDir $INSTDIR
      !insertmacro setInstallModePerAllUsers
      StrCpy $INSTDIR $KSelectedDir
    ${EndIf}
  ${EndIf}
  ; A writable custom folder does not require elevation or a mode-selection page.
FunctionEnd

Function KProgressPre
  StrCpy $KPageNumber 2
FunctionEnd
Function KProgressShow
  FindWindow $KPage "#32770" "" $HWNDPARENT
  FindWindow $KNativeProgress "msctls_progress32" "" $KPage
  !insertmacro KNative Progress '(p $KPage,p $KNativeProgress)'
  Call KRender
FunctionEnd

Function KDone
  ; An update closes by itself; --force-run (installSection.nsh) reopens KINAN.
  ${If} ${isUpdated}
    Abort
  ${EndIf}
  StrCpy $KPageNumber 3
  nsDialogs::Create 1018
  Pop $KPage
  Call KRender
  GetDlgItem $0 $KPage 2014
  SendMessage $0 ${BM_SETCHECK} $KLaunch 0
  nsDialogs::Show
FunctionEnd

Function KDoneLeave
  GetDlgItem $0 $KPage 2014
  SendMessage $0 ${BM_GETCHECK} 0 0 $KLaunch
  ${If} $KDefault == 1
    ${StdUtils.ExecShellAsUser} $0 "ms-settings:defaultapps" "open" ""
  ${EndIf}
  ${If} $KLaunch == 1
    ${StdUtils.ExecShellAsUser} $0 "$appExe" "open" ""
  ${EndIf}
FunctionEnd

Function KUserAbort
  ${If} $KPageNumber == 2
    Abort
  ${EndIf}
  ${If} $KPageNumber < 2
    MessageBox MB_YESNO|MB_ICONQUESTION "$(KCancelConfirm)" IDYES +2
    Abort
  ${EndIf}
FunctionEnd

Function .onInstSuccess
  !insertmacro KNative Phase '(i 5)'
FunctionEnd

LangString KCancelConfirm 1033 "Cancel setup?"
LangString KCancelConfirm 1025 "هل تريد إلغاء التثبيت؟"
LangString KInvalidFolder 1033 "Choose an empty installation folder or the existing KINAN Browser folder."
LangString KInvalidFolder 1025 "اختر مجلدًا فارغًا للتثبيت أو مجلد كنان الحالي."
LangString KNoSpace 1033 "Not enough free disk space."
LangString KNoSpace 1025 "لا تتوفر مساحة كافية على القرص."
LangString KFolderReadOnly 1033 "The selected folder is not writable."
LangString KFolderReadOnly 1025 "لا يمكن الكتابة في المجلد المحدد."
LangString KNativeLoadFailed 1033 "The setup interface could not be loaded. Please run setup again."
LangString KNativeLoadFailed 1025 "تعذر تحميل واجهة التثبيت. يرجى تشغيل المثبت مجددًا."
LangString KAppRunning 1033 "KINAN Browser is open.$\r$\n$\r$\nSave your work, then choose Yes to close it and continue."
LangString KAppRunning 1025 "متصفح كنان مفتوح الآن.$\r$\n$\r$\nاحفظ عملك، ثم اختر «نعم» لإغلاقه والمتابعة."
LangString KAppStillRunning 1033 "KINAN Browser is still open. It may be asking about downloads in progress.$\r$\n$\r$\nChoose Yes to end it now (unsaved work and running downloads are lost), or No to stop."
LangString KAppStillRunning 1025 "ما زال متصفح كنان مفتوحًا، وقد يكون يسألك عن تنزيلات جارية.$\r$\n$\r$\nاختر «نعم» لإنهائه الآن (يضيع ما لم يُحفظ والتنزيلات الجارية)، أو «لا» للإلغاء."
LangString KVpnCleanupFailed 1033 "KINAN could not remove its VPN services (administrator approval is needed).$\r$\n$\r$\nRetry to ask again, Ignore to remove KINAN anyway (the VPN services stay installed), or Abort to stop."
LangString KVpnCleanupFailed 1025 "تعذّر على كنان إزالة خدمات الشبكة الافتراضية الخاصة به (تحتاج موافقة المسؤول).$\r$\n$\r$\nاختر «إعادة المحاولة» للطلب مجددًا، أو «تجاهل» لإزالة كنان مع بقاء تلك الخدمات، أو «إحباط» للإلغاء."
; Message boxes carry the same title as the setup window, not the stock "تنصيب KINAN Browser".
LangString KCaption 1033 "KINAN Browser – Setup"
LangString KCaption 1025 "KINAN Browser – التثبيت"
Caption "$(KCaption)"
!endif
