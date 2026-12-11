$ErrorActionPreference='Continue'
$installer='C:\BigProject\Iris wallpaper\target\release\bundle\nsis\Lumora_0.1.1_x64-setup.exe'
$installDir="$env:LOCALAPPDATA\Lumora"
$state="$env:LOCALAPPDATA\iris\state\active-wallpaper.json"
$stamp=Get-Date -Format 'yyyyMMdd-HHmmss'
$backup="$env:TEMP\lumora-before-update-$stamp.json"
Write-Output "installer exists: $(Test-Path $installer)"
if(Test-Path $installer){ Write-Output "installer md5: $((Get-FileHash $installer -Algorithm MD5).Hash)" }
if(Test-Path $state){ Copy-Item $state $backup; Write-Output "backup: $backup" }
$runKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
Write-Output "autostart before:"
Get-ItemProperty $runKey -ErrorAction SilentlyContinue | Select-Object IrisDaemon,LumoraDaemon | Format-List | Out-String | Write-Output
Get-Process lumora,iris-daemon -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
Start-Process $installer -ArgumentList "/S","/D=$installDir" -Wait
Write-Output "installer exit: $LASTEXITCODE"
Start-Sleep -Seconds 2
Write-Output "files:"
Get-ChildItem $installDir -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -in @('lumora.exe','iris-daemon.exe','LICENSE','NOTICE') } | ForEach-Object { Write-Output "$($_.FullName) $($_.Length)" }
Write-Output "LICENSE md5 match: $((Get-FileHash "$installDir\_up_\LICENSE" -Algorithm MD5).Hash -eq (Get-FileHash 'C:\BigProject\Iris wallpaper\LICENSE' -Algorithm MD5).Hash)"
Write-Output "NOTICE md5 match: $((Get-FileHash "$installDir\_up_\NOTICE" -Algorithm MD5).Hash -eq (Get-FileHash 'C:\BigProject\Iris wallpaper\NOTICE' -Algorithm MD5).Hash)"
Write-Output "autostart after install (before launch):"
Get-ItemProperty $runKey -ErrorAction SilentlyContinue | Select-Object IrisDaemon,LumoraDaemon | Format-List | Out-String | Write-Output
if(Test-Path $state){ Write-Output "wallpaper md5 before/after same: $((Get-FileHash $state -Algorithm MD5).Hash -eq (Get-FileHash $backup -Algorithm MD5).Hash)" ; Get-Content $state -Raw }
# launch manager so ensure_autostart_current runs in Rust too
Start-Process "$installDir\lumora.exe"
Start-Sleep -Seconds 6
Write-Output "autostart after launch:"
Get-ItemProperty $runKey -ErrorAction SilentlyContinue | Select-Object IrisDaemon,LumoraDaemon | Format-List | Out-String | Write-Output
Get-Process lumora,iris-daemon -ErrorAction SilentlyContinue | ForEach-Object { Write-Output "running: $($_.ProcessName) pid=$($_.Id) path=$($_.Path)" }
