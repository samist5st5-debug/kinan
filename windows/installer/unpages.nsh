; KINAN's remover pages, drawn by kinan-setup-ui.dll exactly like setup: confirm, the real NSIS
; progress, done. Compiled into setup (WriteUninstaller writes the remover during installation).
;
; Silent removal (/S) shows none of this and runs the builder's remover unchanged: every update
; (setup runs the previous remover with /S --updated), setup's previous-version removal and any
; scripted uninstall. un.KUnInit returns before extracting anything, both pages skip, and the
; remover section only calls the native library inside ${IfNot} ${Silent} (windows/installer.nsh).
!define KINAN_REMOVER_PAGES
Var KUnData

!define MUI_CUSTOMFUNCTION_UNGUIINIT un.KUnGuiInit
!define MUI_CUSTOMFUNCTION_UNABORT un.KUnUserAbort

UninstPage custom un.KUnConfirm un.KUnConfirmLeave
!define MUI_PAGE_CUSTOMFUNCTION_PRE un.KUnProgressPre
!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.KUnProgressShow
!insertmacro MUI_UNPAGE_INSTFILES
UninstPage custom un.KUnDone un.KUnDoneLeave

; Called at the end of the builder's un.onInit, after it has handled /S and the running-app check.
!macro customUnInit
  Call un.KUnInit
!macroend

Function un.KUnInit
  StrCpy $KUnData 0
  StrCpy $KPageNumber 0
  ${If} ${Silent}
    Return
  ${EndIf}
  InitPluginsDir
  File /oname=$PLUGINSDIR\kinan-setup-ui.dll "${PROJECT_DIR}\build\installer\kinan-setup-ui.dll"
  CreateDirectory "$PLUGINSDIR\kfonts"
  File /oname=$PLUGINSDIR\kfonts\KINANSetup-300.ttf "${PROJECT_DIR}\windows\installer\fonts\KINANSetup-300.ttf"
  File /oname=$PLUGINSDIR\kfonts\KINANSetup-400.ttf "${PROJECT_DIR}\windows\installer\fonts\KINANSetup-400.ttf"
  File /oname=$PLUGINSDIR\kfonts\KINANSetup-500.ttf "${PROJECT_DIR}\windows\installer\fonts\KINANSetup-500.ttf"
  File /oname=$PLUGINSDIR\kfonts\KINANSetup-600.ttf "${PROJECT_DIR}\windows\installer\fonts\KINANSetup-600.ttf"
  ; Same language rule as setup: Arabic when Windows shows Arabic, otherwise English.
  System::Call 'kernel32::GetUserDefaultUILanguage() i.r0'
  IntOp $0 $0 & 0x3ff
  StrCpy $LANGUAGE 1033
  ${If} $0 == 1
    StrCpy $LANGUAGE 1025
  ${EndIf}
  ; Explicit language and theme switches, also used by the native UI QA driver.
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
FunctionEnd

Function un.KUnGuiInit
  ; The custom Done page replaces MUI's finish page: let the progress page advance by itself.
  SetAutoClose true
  !insertmacro KNative Init '(p $HWNDPARENT,w "$PLUGINSDIR\kfonts") i.r0'
  StrCpy $KDpi $0
  !insertmacro KNative Theme '(i $KTheme)'
FunctionEnd

Function un.KRender
  !insertmacro KNative Render '(p $KPage,p $HWNDPARENT,i $LANGUAGE,i $KPageNumber,i 0,w "$INSTDIR")'
FunctionEnd

Function un.KUnConfirm
  ${If} ${Silent}
  ${OrIf} ${isUpdated}
    Abort
  ${EndIf}
  StrCpy $KPageNumber 4
  nsDialogs::Create 1018
  Pop $KPage
  Call un.KRender
  GetDlgItem $0 $KPage 2015
  SendMessage $0 ${WM_SETTEXT} 0 "STR:$INSTDIR"
  GetDlgItem $0 $KPage 2016
  SendMessage $0 ${BM_SETCHECK} $KUnData 0
  nsDialogs::Show
FunctionEnd

Function un.KUnConfirmLeave
  GetDlgItem $0 $KPage 2016
  SendMessage $0 ${BM_GETCHECK} 0 0 $KUnData
FunctionEnd

Function un.KUnProgressPre
  StrCpy $KPageNumber 5
FunctionEnd

Function un.KUnProgressShow
  FindWindow $KPage "#32770" "" $HWNDPARENT
  FindWindow $KNativeProgress "msctls_progress32" "" $KPage
  !insertmacro KNative Progress '(p $KPage,p $KNativeProgress)'
  Call un.KRender
FunctionEnd

Function un.KUnDone
  ${If} ${Silent}
  ${OrIf} ${isUpdated}
    Abort
  ${EndIf}
  StrCpy $KPageNumber 6
  nsDialogs::Create 1018
  Pop $KPage
  Call un.KRender
  nsDialogs::Show
FunctionEnd

Function un.KUnDoneLeave
FunctionEnd

Function un.KUnUserAbort
  ; Files are being removed: closing now would leave a half-removed KINAN.
  ${If} $KPageNumber == 5
    Abort
  ${EndIf}
FunctionEnd

Function un.onUninstSuccess
  ${IfNot} ${Silent}
    !insertmacro KNative Phase '(i 5)'
  ${EndIf}
FunctionEnd

LangString KUnCaption 1033 "KINAN Browser – Uninstall"
LangString KUnCaption 1025 "KINAN Browser – الإزالة"
UninstallCaption "$(KUnCaption)"
