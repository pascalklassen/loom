; Puts the `loom` in the install folder's `bin` on the user's PATH, and takes it off again.

!macro NSIS_HOOK_POSTINSTALL
  nsExec::Exec 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\path.ps1" add "$INSTDIR\bin"'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  nsExec::Exec 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\path.ps1" remove "$INSTDIR\bin"'
!macroend
