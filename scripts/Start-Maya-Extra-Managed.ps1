param([Parameter(Mandatory=$true)][ValidateSet('minimaxflash','inkling2small')][string]$Model)
$ErrorActionPreference = 'Stop'
$root = 'C:\Apps\ProjectMaya'
$config = if ($Model -eq 'minimaxflash') { 'maya-minimax-maya-xs.json' } else { 'maya-inkling-2-small.json' }
$configPath = Join-Path $root $config
if (-not (Test-Path -LiteralPath $configPath)) { throw "Maya config not found: $configPath" }
$settings = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
$expectedModel = if ($Model -eq 'minimaxflash') { 'minimax-m3.1-flash' } else { 'inkling-2-small' }
if ($settings.model_name -ne $expectedModel -or [int]$settings.port -ne 8080) { throw "Maya config does not match $Model or port 8080." }
$service = Join-Path $root 'maya.py'
$python = Join-Path $root '.venv\Scripts\python.exe'
$pidFile = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\data\maya-extra-managed.pid'))
$guardScript = Join-Path $PSScriptRoot 'maya-sleep-guard.ps1'
foreach ($path in @($service,$python,$guardScript)) { if (-not (Test-Path -LiteralPath $path)) { throw "Maya start file is missing: $path" } }
if (Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue) { throw 'Maya port 8080 is already in use' }
$freeMiB = [int]((& nvidia-smi --query-gpu=memory.free --format=csv,noheader,nounits | Select-Object -First 1).Trim())
if ($freeMiB -lt 24576) { throw "Project Maya needs at least 24576 MiB free on GPU 0; currently $freeMiB MiB are free." }
$env:PYTHONIOENCODING = 'utf-8'
$logBase = Join-Path $PSScriptRoot '..\data\maya-extra-managed'
$process = Start-Process -FilePath $python -ArgumentList @($service,'--config',$configPath) -WorkingDirectory $root -RedirectStandardOutput "$logBase.out.log" -RedirectStandardError "$logBase.err.log" -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 2; $process.Refresh()
if ($process.HasExited) { throw "Project Maya exited during startup. See $logBase.err.log" }
$readyFile = Join-Path (Split-Path -Parent $pidFile) 'maya-extra-sleep-guard.ready'
$guardErrLog = "$logBase.sleep-guard.err.log"
Remove-Item -LiteralPath $readyFile -Force -ErrorAction SilentlyContinue
$startedTicks = $process.StartTime.ToUniversalTime().Ticks
$guard = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',$guardScript,'-ProcessId',$process.Id,'-ProcessStartUtcTicks',$startedTicks,'-ReadyFile',$readyFile) -RedirectStandardError $guardErrLog -PassThru -WindowStyle Hidden
$guardDeadline = (Get-Date).AddSeconds(8)
while (-not (Test-Path -LiteralPath $readyFile) -and (Get-Date) -lt $guardDeadline) { $guard.Refresh(); if ($guard.HasExited) { break }; Start-Sleep -Milliseconds 100 }
$process.Refresh(); $guard.Refresh()
if (-not (Test-Path -LiteralPath $readyFile) -or $process.HasExited -or $guard.HasExited) {
  if (-not $guard.HasExited) { Stop-Process -Id $guard.Id -Force -ErrorAction SilentlyContinue }
  & taskkill.exe /PID $process.Id /T /F | Out-Null
  Remove-Item -LiteralPath $readyFile -Force -ErrorAction SilentlyContinue
  $detail = if (Test-Path -LiteralPath $guardErrLog) { Get-Content -LiteralPath $guardErrLog -Raw } else { '' }
  throw "Could not confirm Maya sleep prevention; Maya was stopped. $detail"
}
Remove-Item -LiteralPath $readyFile -Force -ErrorAction SilentlyContinue
$record = @{ pid = $process.Id; executable = $python; started_utc_ticks = $startedTicks; sleep_guard_pid = $guard.Id; sleep_guard_executable = $guard.Path; sleep_guard_started_utc_ticks = $guard.StartTime.ToUniversalTime().Ticks }
$record | ConvertTo-Json | Set-Content -LiteralPath $pidFile -Encoding ascii
Write-Output "Project Maya extra model started (PID $($process.Id)); sleep prevention confirmed."
