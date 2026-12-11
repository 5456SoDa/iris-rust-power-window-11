$stateDir="$env:LOCALAPPDATA\iris\state"
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null
$cfg=@{
 id='smoke-gif'
 source=@{ kind='image'; path='C:\Users\ASUS\Pictures\My Photo\darakuen-shoushimin.gif' }
 target=@{ kind='all' }
 playback=@{ rate=1.0; looping=$true; muted=$false }
 audio_reactive=$false
 volume=1.0
 fps_cap=$null
 scale='fill'
 pause_on_fullscreen=$true
 pause_on_game=$true
 battery_fps=$null
 render_scale=1.0
 battery_static=$false
 gpu_preference='auto'
}
$json=$cfg | ConvertTo-Json -Depth 6
$utf8NoBom=New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText("$stateDir\active-wallpaper.json",$json,$utf8NoBom)
Get-Content "$stateDir\active-wallpaper.json" -Raw
Get-Process lumora,iris-daemon -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
Start-Process "$env:LOCALAPPDATA\Lumora\iris-daemon.exe"
Start-Sleep -Seconds 6
Get-Process iris-daemon -ErrorAction SilentlyContinue | ForEach-Object { Write-Output "daemon pid=$($_.Id)" }
Start-Process "$env:LOCALAPPDATA\Lumora\lumora.exe"
Start-Sleep -Seconds 3
Write-Output "--- log tail ---"
Get-Content "$env:LOCALAPPDATA\iris\logs\iris-daemon-2026-12-11.log" -Tail 6
