; Iris uninstall cleanup.
; Removes only data Iris itself creates outside the install folder:
; - the HKCU Run value that starts iris-daemon at sign-in
; - %LOCALAPPDATA%\iris\state (active wallpaper and autostart marker)
; - %LOCALAPPDATA%\iris\video-wallpaper (staged video/GIF cache)
; User wallpaper files are never touched.

!macro IrisUninstallCleanup
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "IrisDaemon"
  StrCmp $LOCALAPPDATA "" iris_cleanup_done
  RMDir /r "$LOCALAPPDATA\iris\state"
  RMDir /r "$LOCALAPPDATA\iris\video-wallpaper"
  iris_cleanup_done:
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro IrisUninstallCleanup
!macroend
