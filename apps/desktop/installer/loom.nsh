; Installer hooks: put the `loom` command's folder on the user's PATH, and take
; it off again on uninstall, with "Start Loom when I sign in"
; (src/main/start-at-sign-in.ts). An update runs the old uninstaller first, so
; both stay through it.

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
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Loom"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Loom"
  ${endIf}
!macroend
