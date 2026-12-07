$ErrorActionPreference = 'Stop'
$pidFile = Join-Path (Split-Path $PSScriptRoot -Parent) 'data\strata-sc117-q2-managed.pid'
if (-not (Test-Path -LiteralPath $pidFile)) {
    if (Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue) {
        throw 'Port 8080 is in use outside OPM control; stop it manually'
    }
    return
}
$saved = Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json
$managedPid = [int]$saved.pid
$process = Get-Process -Id $managedPid -ErrorAction SilentlyContinue
if ($process) {
    if (-not $saved.startedAt -or
        [math]::Abs(($process.StartTime.ToUniversalTime() - ([datetime]$saved.startedAt).ToUniversalTime()).TotalSeconds) -ge 2) {
        throw 'Q2_0 process identity changed; refusing to stop it'
    }
    Stop-Process -Id $managedPid -Force
} elseif (Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue) {
    throw 'Q2_0 process ownership cannot be verified; stop it manually'
}
Remove-Item -LiteralPath $pidFile
for ($i = 0; $i -lt 30; $i++) {
    if (-not (Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue)) { return }
    Start-Sleep -Seconds 1
}
throw 'Q2_0 port 8080 did not close after stopping'

