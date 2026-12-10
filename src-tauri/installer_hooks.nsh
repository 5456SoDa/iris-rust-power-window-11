; Iris uninstall cleanup.
; Removes only data Iris itself creates outside the install folder:
; - the HKCU Run value that starts iris-daemon at sign-in
; - %LOCALAPPDATA%\iris\state (active wallpaper and autostart marker)
; - %LOCALAPPDATA%\iris\video-wallpaper (staged video/GIF cache)
; User wallpaper files are never touched.
;
; When an upgrade runs this uninstaller in update mode (/UPDATE), $UpdateMode
; is 1 and the cleanup is skipped, so the active wallpaper, the autostart
; entry and the staged video cache survive the upgrade. The context below
; matches the template: $UpdateMode is set in un.onInit before this hook runs.

!macro IrisUninstallCleanup
  StrCmp $UpdateMode "1" iris_cleanup_done
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "IrisDaemon"
  StrCmp $LOCALAPPDATA "" iris_cleanup_done
  RMDir /r "$LOCALAPPDATA\iris\state"
  RMDir /r "$LOCALAPPDATA\iris\video-wallpaper"
  iris_cleanup_done:
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro IrisUninstallCleanup
!macroend
