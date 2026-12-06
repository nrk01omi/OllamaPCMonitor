$ErrorActionPreference = 'Stop'
$root = 'C:\Apps\Strata\terminal'
$config = Join-Path $root 'strata-orca-iq3_xxs.json'
$modelDir = 'D:\Maya-data\models\OrcaRouter-Qwen3.8-Flash-Next-Uncensored-IQ3_XXS'
$firstShard = Join-Path $modelDir 'Qwen3.8-Flash-Next-Uncensored-IQ3_XXS-00001-of-00002.gguf'
$secondShard = Join-Path $modelDir 'Qwen3.8-Flash-Next-Uncensored-IQ3_XXS-00002-of-00002.gguf'
$pack = 'D:\Strata-data\packs\orca-iq3_xxs'
$pidFile = Join-Path (Split-Path $PSScriptRoot -Parent) 'data\strata-managed.pid'
foreach ($path in @($config, $firstShard, $secondShard, (Join-Path $pack 'dense.bin'), (Join-Path $pack 'compat-bf16.json'),
        (Join-Path $pack 'tokenizer\vocab.json'), (Join-Path $pack 'tokenizer\chat_template.jinja'))) {
    if (-not (Test-Path -LiteralPath $path)) { throw "OrcaRouter Uncensored is not prepared ($path missing). Use the OPM setup action first." }
}
$configData = Get-Content -LiteralPath $config -Raw | ConvertFrom-Json
$contextIndex = [array]::IndexOf($configData.args, '--max-context')
if ($contextIndex -lt 0 -or [int]$configData.args[$contextIndex + 1] -ne 32768) { throw 'OrcaRouter Uncensored must use its prepared 32K context configuration' }
$freeRamBytes = [int64](Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).FreePhysicalMemory * 1KB
if ($freeRamBytes -lt 52GB) { throw "OrcaRouter IQ3_XXS needs about 49.8 GiB of available RAM plus runtime headroom; currently $([math]::Round($freeRamBytes / 1GB, 1)) GiB is free" }
if (Test-Path -LiteralPath $pidFile) {
    $saved = Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json
    if (Get-Process -Id ([int]$saved.pid) -ErrorAction SilentlyContinue) { throw "Managed Strata process $($saved.pid) is already running" }
    Remove-Item -LiteralPath $pidFile
}
if (Get-NetTCPConnection -LocalPort 18082 -State Listen -ErrorAction SilentlyContinue) { throw 'Port 18082 is already in use' }

$launcher = Join-Path $PSScriptRoot 'Start-Strata.ps1'
$startArgs = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $launcher,
    '-ContextSize', '32768', '-Port', '18082', '-ConfigPath', $config)
$quotedArgs = $startArgs | ForEach-Object { '"' + $_.Replace('"', '\\"') + '"' }
$process = Start-Process -FilePath 'powershell.exe' -ArgumentList ($quotedArgs -join ' ') -WorkingDirectory $root -WindowStyle Hidden -PassThru
@{ pid = $process.Id; startedAt = $process.StartTime.ToUniversalTime().ToString('o') } | ConvertTo-Json -Compress | Set-Content -LiteralPath $pidFile -NoNewline
Start-Sleep -Seconds 2
if ($process.HasExited) {
    Remove-Item -LiteralPath $pidFile -ErrorAction SilentlyContinue
    throw "OrcaRouter Strata launcher exited immediately (code $($process.ExitCode))"
}
Write-Output "OrcaRouter Uncensored IQ3_XXS 32K launch started (PID $($process.Id), API http://127.0.0.1:18082/v1)"
