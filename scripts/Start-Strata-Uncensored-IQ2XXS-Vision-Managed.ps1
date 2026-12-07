$ErrorActionPreference = 'Stop'
$root = 'C:\Apps\Strata\terminal'
$config = Join-Path $root 'strata-orca-iq2_xxs-vision.json'
$modelDir = 'D:\Maya-data\models\OrcaRouter-Qwen3.8-Flash-Next-Uncensored-IQ2_XXS'
$firstShard = Join-Path $modelDir 'Qwen3.8-Flash-Next-Uncensored-IQ2_XXS-00001-of-00002.gguf'
$secondShard = Join-Path $modelDir 'Qwen3.8-Flash-Next-Uncensored-IQ2_XXS-00002-of-00002.gguf'
$mmproj = 'D:\Maya-data\models\OrcaRouter-Qwen3.8-Flash-Next-Uncensored-IQ3_XXS\mmproj-Qwen3.8-Flash-Next-Uncensored-F16.gguf'
$pack = 'D:\Strata-data\packs\orca-iq2_xxs'
$pidFile = Join-Path (Split-Path $PSScriptRoot -Parent) 'data\strata-managed.pid'
foreach ($path in @($config, $firstShard, $secondShard, $mmproj, (Join-Path $pack 'dense.bin'), (Join-Path $pack 'compat-bf16.json'),
        (Join-Path $pack 'tokenizer\vocab.json'), (Join-Path $pack 'tokenizer\chat_template.jinja'), (Join-Path $root 'engine\strata-vision.exe'))) {
    if (-not (Test-Path -LiteralPath $path)) { throw "OrcaRouter IQ2_XXS Vision is not prepared ($path missing). Use the IQ2_XXS setup action first." }
}
if ((Get-Item -LiteralPath $firstShard).Length -ne 44615966944 -or (Get-Item -LiteralPath $secondShard).Length -ne 30232371488) {
    throw 'OrcaRouter IQ2_XXS shards do not match the pinned Hub sizes.'
}
if ((Get-Item -LiteralPath $mmproj).Length -ne 907543296) { throw 'OrcaRouter Vision projector does not match the pinned file size.' }
$configData = Get-Content -LiteralPath $config -Raw | ConvertFrom-Json
$contextIndex = [array]::IndexOf($configData.args, '--max-context')
if ($contextIndex -lt 0 -or [int]$configData.args[$contextIndex + 1] -ne 131072) { throw 'OrcaRouter IQ2_XXS Vision must use its prepared 128K context configuration' }
if ([array]::IndexOf($configData.args, '--spec') -lt 0 -or [int]$configData.args[[array]::IndexOf($configData.args, '--spec') + 1] -lt 2) {
    throw 'OrcaRouter IQ2_XXS native pack must use --spec 2 or greater.'
}
if (-not $configData.args.Contains('--vision') -or $configData.vision.mmproj -ne $mmproj -or -not $configData.vision.gpu -or
    $configData.model_name -ne 'orcarouter-qwen3.8-flash-next-uncensored-iq2_xxs') {
    throw 'OrcaRouter IQ2_XXS Vision config does not point to the expected model and projector.'
}
$freeRamBytes = [int64](Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).FreePhysicalMemory * 1KB
# The first 128K Vision launch used about 43.5 GiB of available RAM through ready state. Keep a 3.5 GiB margin above that observation plus the engine's 2.5 GiB internal floor.
if ($freeRamBytes -lt 47GB) { throw "OrcaRouter IQ2_XXS Vision needs at least 47 GiB available RAM for a guarded startup; currently $([math]::Round($freeRamBytes / 1GB, 1)) GiB is free" }
if (Test-Path -LiteralPath $pidFile) {
    $saved = Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json
    if (Get-Process -Id ([int]$saved.pid) -ErrorAction SilentlyContinue) { throw "Managed Strata process $($saved.pid) is already running" }
    Remove-Item -LiteralPath $pidFile
}
if (Get-NetTCPConnection -LocalPort 18082 -State Listen -ErrorAction SilentlyContinue) { throw 'Port 18082 is already in use' }
$launcher = Join-Path $PSScriptRoot 'Start-Strata.ps1'
$startArgs = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $launcher,
    '-ContextSize', '131072', '-Port', '18082', '-ConfigPath', $config)
$quotedArgs = $startArgs | ForEach-Object { '"' + $_.Replace('"', '\"') + '"' }
$process = Start-Process -FilePath 'powershell.exe' -ArgumentList ($quotedArgs -join ' ') -WorkingDirectory $root -WindowStyle Hidden -PassThru
@{ pid = $process.Id; startedAt = $process.StartTime.ToUniversalTime().ToString('o') } | ConvertTo-Json -Compress | Set-Content -LiteralPath $pidFile -NoNewline
Start-Sleep -Seconds 2
if ($process.HasExited) {
    Remove-Item -LiteralPath $pidFile -ErrorAction SilentlyContinue
    throw "OrcaRouter IQ2_XXS Strata Vision launcher exited immediately (code $($process.ExitCode))"
}
Write-Output "OrcaRouter Uncensored IQ2_XXS Vision 128K launch started (PID $($process.Id), API http://127.0.0.1:18082/v1)"
