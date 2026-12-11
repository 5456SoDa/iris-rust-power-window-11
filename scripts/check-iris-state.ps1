<#
.SYNOPSIS
  Read-only check of Lumora (legacy Iris) install state on Windows.

.DESCRIPTION
  Checks, without changing any real data:
    1. Installed app (uninstall registry entry) and its exe files
    2. Sign-in autostart value (HKCU Run -> LumoraDaemon, or legacy IrisDaemon) and its target file
    3. First-run marker file
    4. Saved active wallpaper (active-wallpaper.json) and its source file
    5. State folders that should survive an upgrade
    6. LICENSE/APACHE-2.0 bundled in the install folder and $1 label bug in installed JS

  The script only reads. The single exception is -SaveBaseline, which writes
  the report JSON to the path you give. Use that before an install/upgrade,
  then run again with -Baseline <file> after it to compare.

.EXAMPLE
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\check-iris-state.ps1

.EXAMPLE
  # Before install/upgrade: save a baseline report
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\check-iris-state.ps1 -SaveBaseline before.json

  # After install/upgrade: compare against the baseline
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\check-iris-state.ps1 -Baseline before.json

.NOTES
  Exit code is 1 when any check is FAIL, otherwise 0.
  A running daemon is reported as WARN when absent, because the daemon does
  not start by itself until Lumora is opened once.
#>
param(
    [string]$Baseline,
    [string]$SaveBaseline
)

$ErrorActionPreference = "Continue"

$stateDir = Join-Path $env:LOCALAPPDATA "iris\state"
$videoDir = Join-Path $env:LOCALAPPDATA "iris\video-wallpaper"
$runKey   = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$runValue = "LumoraDaemon"
$legacyRunValue = "IrisDaemon"

$findings = New-Object System.Collections.Generic.List[object]

function Add-Check {
    param([string]$Name, [string]$Status, [string]$Detail)
    $findings.Add([pscustomobject]@{ Name = $Name; Status = $Status; Detail = $Detail })
    Write-Host ("[{0}] {1} - {2}" -f $Status, $Name, $Detail)
}

# --- 1. Installed app -------------------------------------------------------
$installLocations = @()
$uninstallRoots = @(
    "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*"
)
foreach ($root in $uninstallRoots) {
    Get-ItemProperty $root -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -like "*lumora*" -or $_.DisplayName -like "*iris*" } |
        ForEach-Object {
            if ($_.InstallLocation) { $installLocations += $_.InstallLocation.Trim().Trim('"').TrimEnd("\") }
            Add-Check "install-entry" "PASS" ("{0} version {1} at {2}" -f $_.DisplayName, $_.DisplayVersion, $_.InstallLocation)
        }
}
if ($installLocations.Count -eq 0) {
    Add-Check "install-entry" "FAIL" "no Lumora/Iris uninstall entry found in registry"
    $common = @(
        (Join-Path $env:LOCALAPPDATA "Lumora"),
        (Join-Path $env:LOCALAPPDATA "iris"),
        (Join-Path $env:LOCALAPPDATA "Programs\lumora"),
        (Join-Path $env:LOCALAPPDATA "Programs\iris"),
        (Join-Path $env:ProgramFiles "lumora"),
        (Join-Path $env:ProgramFiles "iris")
    )
    foreach ($loc in $common) {
        if ((Test-Path (Join-Path $loc "lumora.exe")) -or (Test-Path (Join-Path $loc "iris.exe"))) {
            $installLocations += $loc
        }
    }
}

foreach ($exeName in @("lumora.exe", "iris.exe", "iris-daemon.exe")) {
    $found = $false
    foreach ($loc in $installLocations) {
        if (Test-Path (Join-Path $loc $exeName)) { $found = $true; break }
    }
    if ($found) {
        Add-Check "exe:$exeName" "PASS" "found under install location"
    } elseif ($exeName -eq "iris.exe") {
        Add-Check "exe:$exeName" "WARN" "legacy manager exe not present (expected after Lumora rename)"
    } elseif ($exeName -eq "lumora.exe") {
        Add-Check "exe:$exeName" "FAIL" "not found in: $($installLocations -join '; ')"
    } else {
        Add-Check "exe:$exeName" "FAIL" "not found in: $($installLocations -join '; ')"
    }
}

# --- 2. Sign-in autostart ---------------------------------------------------
$runCmd = $null
$activeRunValue = $runValue
try {
    $runCmd = (Get-ItemProperty -Path $runKey -Name $runValue -ErrorAction Stop).$runValue
} catch { }
if (-not $runCmd) {
    try {
        $runCmd = (Get-ItemProperty -Path $runKey -Name $legacyRunValue -ErrorAction Stop).$legacyRunValue
        $activeRunValue = $legacyRunValue
    } catch { }
}
if ($runCmd) {
    $target = $runCmd.Trim('"')
    if (Test-Path $target) {
        Add-Check "autostart" "PASS" "$activeRunValue -> $runCmd"
        if ($target -like "*Lumora*") {
            Add-Check "autostart-target" "PASS" "points at the Lumora folder"
        } elseif ($target -like "*\\iris\\*") {
            Add-Check "autostart-target" "WARN" "points at the old iris folder (manager will move it on next launch): $runCmd"
        } else {
            Add-Check "autostart-target" "WARN" "custom path: $runCmd"
        }
    } else {
        Add-Check "autostart" "FAIL" "$activeRunValue points to a missing file: $runCmd"
    }
} else {
    Add-Check "autostart" "FAIL" "$runValue/$legacyRunValue is not set in $runKey"
}

# --- 3. First-run marker -----------------------------------------------------
$marker = Join-Path $stateDir "autostart-initialized"
if (Test-Path $marker) {
    Add-Check "autostart-marker" "PASS" $marker
} else {
    Add-Check "autostart-marker" "WARN" "marker missing (normal before first launch): $marker"
}

# --- 4. Saved active wallpaper ----------------------------------------------
$activeFile = Join-Path $stateDir "active-wallpaper.json"
$activeSourcePath = $null
if (Test-Path $activeFile) {
    try {
        $cfg = Get-Content $activeFile -Raw | ConvertFrom-Json
        if ($cfg.source.path) { $activeSourcePath = $cfg.source.path }
        if ($cfg.source.Path) { $activeSourcePath = $cfg.source.Path }
        foreach ($prop in $cfg.source.PSObject.Properties) {
            if ($prop.Value.path) { $activeSourcePath = $prop.Value.path }
            if ($prop.Value.Path) { $activeSourcePath = $prop.Value.Path }
        }
        $targetText = $cfg.target | ConvertTo-Json -Compress
        if ($activeSourcePath -and (Test-Path $activeSourcePath)) {
            Add-Check "active-wallpaper" "PASS" "id=$($cfg.id) source=$activeSourcePath target=$targetText"
        } elseif ($activeSourcePath) {
            Add-Check "active-wallpaper" "FAIL" "source file missing on disk: $activeSourcePath"
        } else {
            Add-Check "active-wallpaper" "WARN" "file parses but no source path found: id=$($cfg.id)"
        }
    } catch {
        Add-Check "active-wallpaper" "FAIL" "cannot parse ${activeFile}: $($_.Exception.Message)"
    }
} else {
    Add-Check "active-wallpaper" "WARN" "no saved wallpaper yet: $activeFile"
}

# --- 5. State folders ---------------------------------------------------------
foreach ($pair in @(@("state-dir", $stateDir), @("video-cache-dir", $videoDir))) {
    if (Test-Path $pair[1]) {
        Add-Check $pair[0] "PASS" $pair[1]
    } else {
        Add-Check $pair[0] "WARN" "not present (created on first use): $($pair[1])"
    }
}

# --- 6. Running processes (info only) -----------------------------------------
$daemon = Get-Process -Name "iris-daemon" -ErrorAction SilentlyContinue
if ($daemon) {
    Add-Check "daemon-running" "PASS" "pid $($daemon.Id -join ',')"
} else {
    Add-Check "daemon-running" "WARN" "iris-daemon is not running right now"
}

# --- 7. Bundled license files ----------------------------------------------
$rootPath = Split-Path -Parent $PSScriptRoot
foreach ($loc in $installLocations) {
    foreach ($licName in @("LICENSE", "NOTICE")) {
        $bundled = Join-Path $loc "_up_\$licName"
        $srcPath = Join-Path $rootPath $licName
        if (-not (Test-Path $bundled)) {
            Add-Check "license-file:$licName" "FAIL" "missing at $bundled"
        } elseif ((Test-Path $srcPath) -and ((Get-FileHash $bundled -Algorithm MD5).Hash -ne (Get-FileHash $srcPath -Algorithm MD5).Hash)) {
            Add-Check "license-file:$licName" "FAIL" "installed copy differs from repo copy: $bundled"
        } else {
            Add-Check "license-file:$licName" "PASS" $bundled
        }
    }
}

# --- 8. $1 label bug in installed JS ----------------------------------------
# The frontend JS is embedded in lumora.exe (Tauri), so search there.
$mainExe = Join-Path $installLocations[0] "lumora.exe"
if (Test-Path $mainExe) {
    # Search raw bytes: Select-String also matches UTF-16 text in the PE
    # headers, which gives false hits. The embedded JS is plain ASCII here.
    $bytes = [System.IO.File]::ReadAllBytes($mainExe)
    $needle = [System.Text.Encoding]::ASCII.GetBytes('$1{')
    $found = $false
    for ($i = 0; $i -le $bytes.Length - $needle.Length; $i++) {
        if ($bytes[$i] -eq $needle[0] -and $bytes[$i+1] -eq $needle[1] -and $bytes[$i+2] -eq $needle[2]) { $found = $true; break }
    }
    if ($found) {
        Add-Check "label-dollar1" "FAIL" "found `$1{ in lumora.exe"
    } else {
        Add-Check "label-dollar1" "PASS" "no `$1{ in lumora.exe"
    }
} else {
    Add-Check "label-dollar1" "WARN" "lumora.exe not found under $($installLocations[0])"
}

# --- Summary ------------------------------------------------------------------
$failCount = @($findings | Where-Object Status -eq "FAIL").Count
$warnCount = @($findings | Where-Object Status -eq "WARN").Count
Write-Host ""
Write-Host "Summary: $(@($findings | Where-Object Status -eq 'PASS').Count) PASS, $warnCount WARN, $failCount FAIL"

$autostartPresent = [bool]$runCmd
$markerPresent = [bool](Test-Path -LiteralPath $marker)
$activePresent = [bool](Test-Path -LiteralPath $activeFile)
$report = [pscustomobject][ordered]@{
    CheckedAt        = (Get-Date).ToString("s")
    AutostartPresent = $autostartPresent
    MarkerPresent    = $markerPresent
    ActivePresent    = $activePresent
    ActiveSourcePath = $activeSourcePath
    InstallLocations = @($installLocations)
    Findings         = @($findings | ForEach-Object { [pscustomobject][ordered]@{ Name = $_.Name; Status = $_.Status; Detail = $_.Detail } })
}

# --- Optional: save baseline (the only write this script can do) --------------
if ($SaveBaseline) {
    $report | ConvertTo-Json -Depth 5 | Set-Content -Path $SaveBaseline -Encoding UTF8
    Write-Host "Baseline saved to: $SaveBaseline"
}

# --- Optional: compare against a baseline -------------------------------------
if ($Baseline) {
    Write-Host ""
    Write-Host "--- Compare with baseline: $Baseline ---"
    if (-not (Test-Path $Baseline)) {
        Write-Host "[FAIL] baseline file not found: $Baseline"
        exit 1
    }
    $base = Get-Content $Baseline -Raw | ConvertFrom-Json
    $compare = @(
        @("autostart kept", $base.AutostartPresent, $report.AutostartPresent),
        @("marker kept",    $base.MarkerPresent,    $report.MarkerPresent),
        @("wallpaper kept", $base.ActivePresent,    $report.ActivePresent),
        @("wallpaper source unchanged", $base.ActiveSourcePath, $report.ActiveSourcePath)
    )
    $compareFail = 0
    foreach ($c in $compare) {
        $same = ("$($c[1])" -eq "$($c[2])")
        if ($same) {
            Write-Host "[PASS] $($c[0]): $($c[2])"
        } else {
            Write-Host "[FAIL] $($c[0]): was '$($c[1])' now '$($c[2])'"
            $compareFail++
        }
    }
    if ($compareFail -gt 0) { $failCount += $compareFail }
}

if ($failCount -gt 0) { exit 1 }
exit 0
