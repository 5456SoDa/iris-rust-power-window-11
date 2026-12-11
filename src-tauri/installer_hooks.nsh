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
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "LumoraDaemon"
  StrCmp $LOCALAPPDATA "" iris_cleanup_done
  ; Skip state removal when a Lumora install already exists: this runs
  ; when the new installer uninstalls the old Iris first, and deleting
  ; the shared state there loses the saved wallpaper.
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Lumora" "DisplayName"
  StrCmp $0 "" iris_cleanup_state
  Goto iris_cleanup_done
  iris_cleanup_state:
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
  !insertmacro IrisFixAutostart
!macroend

; Point sign-in start at the daemon in this install folder when the user
; had it on under either name (legacy IrisDaemon or LumoraDaemon). The
; manager also repairs this on launch; this keeps sign-in working even
; before the manager is opened after an install or upgrade.
!macro IrisFixAutostart
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "IrisDaemon"
  StrCmp $0 "" lumora_fix_new
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "LumoraDaemon" '"$INSTDIR\iris-daemon.exe"'
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "IrisDaemon"
  Goto lumora_fix_done
  lumora_fix_new:
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "LumoraDaemon"
  StrCmp $0 "" lumora_fix_done
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "LumoraDaemon" '"$INSTDIR\iris-daemon.exe"'
  lumora_fix_done:
!macroend


!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro IrisStopDaemon
!macroend
