; Installer hooks (plan step 6.4): put the `loom` command's folder on the
; user's PATH, and take it off again on uninstall. An update runs the old
; uninstaller first, so the folder stays on PATH through it.

!include WinMessages.nsh

!macro loomUserPath action
  nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\bin\user-path.ps1" ${action} -Folder "$INSTDIR\resources\bin"'
  Pop $0
  ; Open terminals keep their PATH; new ones read it after this broadcast.
  SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000
!macroend

!macro customInstall
  !insertmacro loomUserPath "-Add"
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    !insertmacro loomUserPath "-Remove"
  ${endIf}
!macroend
