$ErrorActionPreference = 'Stop'
$root = 'C:\Users\omik\AppData\Local\Strata\install'
$terminal = 'F:\Strata\terminal\0.1.69'
$python = 'F:\Strata\terminal\current\python\python.exe'
$config = Join-Path (Split-Path $root -Parent) 'launch/q2_0-32k.json'
$server = Join-Path $terminal 'serve\server.py'
$pidFile = Join-Path (Split-Path $PSScriptRoot -Parent) 'data\strata-q2-managed.pid'

foreach ($file in @($python, $config, $server)) {
    if (-not (Test-Path -LiteralPath $file)) { throw "Q2_0 prerequisite missing: $file" }
}
$settings = Get-Content -LiteralPath $config -Raw | ConvertFrom-Json
if ($settings.model_name -ne 'qwen3.8-flash-next-q2_0' -or -not $settings.api_key) {
    throw 'Q2_0 config has an unexpected model or no API key'
}
if (Test-Path -LiteralPath $pidFile) {
    $saved = Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json
    if (Get-Process -Id ([int]$saved.pid) -ErrorAction SilentlyContinue) { throw 'Managed Q2_0 process is already running' }
    Remove-Item -LiteralPath $pidFile
}
if (Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue) {
    throw 'Port 8080 is already in use; stop the existing server first'
}

$arguments = @($server, '--engine', 'strata', '--config', $config, '--host', '127.0.0.1', '--port', '8080') |
    ForEach-Object { '"' + $_.Replace('"', '\"') + '"' }
$process = Start-Process -FilePath $python -ArgumentList ($arguments -join ' ') -WorkingDirectory $terminal -WindowStyle Hidden -PassThru
@{ pid = $process.Id; startedAt = $process.StartTime.ToUniversalTime().ToString('o') } |
    ConvertTo-Json -Compress | Set-Content -LiteralPath $pidFile -NoNewline
Start-Sleep -Seconds 2
if ($process.HasExited) {
    Remove-Item -LiteralPath $pidFile -ErrorAction SilentlyContinue
    throw "Q2_0 server exited immediately (code $($process.ExitCode))"
}
Write-Host "Q2_0 startup begun (PID $($process.Id))"
