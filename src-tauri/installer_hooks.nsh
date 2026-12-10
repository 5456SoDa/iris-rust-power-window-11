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
  !insertmacro IrisStopDaemon
  !insertmacro IrisUninstallCleanup
!macroend

; Stop a running iris-daemon before files are replaced.
; An old daemon keeps its deleted exe locked and keeps answering the IPC
; pipe, so the new manager thinks the engine is up and never starts the
; new one. taskkill needs no admin for a daemon this user started; when
; it was started elevated the kill fails here and the manager-side
; check in supervisor.rs respawns beside itself instead.
; Runs on every install, including an upgrade over the old version.
!macro IrisStopDaemon
  nsExec::ExecToLog 'taskkill.exe /F /IM iris-daemon.exe'
  Pop $0
  Sleep 500
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro IrisStopDaemon
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro IrisStopDaemon
!macroend


!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro IrisStopDaemon
!macroend
