<#
.SYNOPSIS
  Sample iris-daemon memory over a long run to spot a leak.

.DESCRIPTION
  Appends one row per sample to a CSV: timestamp, pid, working set MB,
  private bytes MB, handles, threads. A leak shows as working set that
  keeps climbing for days without coming back down. Nothing is changed:
  this only reads process counters.

.EXAMPLE
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\iris-memory-watch.ps1
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\iris-memory-watch.ps1 -Minutes 5 -EverySeconds 30
#>
param(
    [string]$Out = "$env:LOCALAPPDATA\iris\logs\memory-watch.csv",
    [int]$Minutes = 0,
    [int]$EverySeconds = 60
)

$ErrorActionPreference = "Continue"
$start = Get-Date
$deadline = if ($Minutes -gt 0) { $start.AddMinutes($Minutes) } else { $null }
$dir = Split-Path $Out -Parent
if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
if (-not (Test-Path $Out)) {
    "timestamp,pid,working_set_mb,private_mb,handles,threads" | Set-Content -Path $Out -Encoding UTF8
}
Write-Host "Watching iris-daemon every ${EverySeconds}s -> $Out (Ctrl+C to stop)"
while ($true) {
    foreach ($p in Get-Process -Name "iris-daemon" -ErrorAction SilentlyContinue) {
        $ws = [math]::Round($p.WorkingSet64 / 1MB, 2)
        $priv = [math]::Round($p.PrivateMemorySize64 / 1MB, 2)
        $row = "{0},{1},{2},{3},{4},{5}" -f (Get-Date).ToString("s"), $p.Id, $ws, $priv, $p.Handles, (Get-Process -Id $p.Id -ErrorAction SilentlyContinue).Threads.Count
        $row | Add-Content -Path $Out -Encoding UTF8
        Write-Host $row
    }
    if ($deadline -and (Get-Date) -ge $deadline) { break }
    Start-Sleep -Seconds $EverySeconds
}
