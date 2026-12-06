$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new()
$repo = 'orcarouter/Qwen3.8-Flash-Next-Uncensored-GGUF'
$revision = '98eb3357afd966c25cadd082c7f830eafde7aa52'
$root = 'C:\Apps\Strata\terminal'
$python = Join-Path $root '.venv\Scripts\python.exe'
$modelDir = 'D:\Maya-data\models\OrcaRouter-Qwen3.8-Flash-Next-Uncensored-IQ3_XXS'
$packDir = 'D:\Strata-data\packs\orca-iq3_xxs'
$dataDir = 'D:\Strata-data'
$firstName = 'Qwen3.8-Flash-Next-Uncensored-IQ3_XXS-00001-of-00002.gguf'
$secondName = 'Qwen3.8-Flash-Next-Uncensored-IQ3_XXS-00002-of-00002.gguf'
$visionName = 'mmproj-Qwen3.8-Flash-Next-Uncensored-F16.gguf'
$visionBytes = 907543296
$shards = @(
    @{ Name = $firstName; Bytes = 44637691008 },
    @{ Name = $secondName; Bytes = 40564977024 }
)
$mtpDir = Join-Path $dataDir 'mtp\rt'
$configPath = Join-Path $root 'strata-orca-iq3_xxs.json'

foreach ($path in @($python, (Join-Path $root 'tools\iq_pack.py'), (Join-Path $root 'tools\strata_gguf.py'),
        (Join-Path $mtpDir 'experts.bin'), (Join-Path $mtpDir 'draft_vocab.bin'), (Join-Path $root 'data\expert-profile.bin'))) {
    if (-not (Test-Path -LiteralPath $path)) { throw "Required Strata setup file is missing: $path" }
}
$volume = Get-Volume -DriveLetter D
$needBytes = 100GB
if ($volume.SizeRemaining -lt $needBytes) { throw "D: needs at least 100 GB free; currently $([math]::Round($volume.SizeRemaining / 1GB, 1)) GB is free" }

$hf = Get-Command hf.exe -ErrorAction SilentlyContinue
if (-not $hf) { $hf = Get-Command hf -ErrorAction SilentlyContinue }
if (-not $hf) { throw 'Hugging Face CLI (hf) is not installed or is not on PATH' }
$identity = (& $hf.Source auth whoami 2>&1 | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $identity -match '^Not logged in\.?$') {
    [Console]::Error.WriteLine('HF_ACCESS_REQUIRED: Log in to Hugging Face CLI and accept access to the gated OrcaRouter repository, then retry.')
    exit 22
}

New-Item -ItemType Directory -Force -Path $modelDir | Out-Null
$allShardsReady = @($shards | ForEach-Object {
    $path = Join-Path $modelDir $_.Name
    (Test-Path -LiteralPath $path) -and (Get-Item -LiteralPath $path).Length -eq $_.Bytes
} | Where-Object { -not $_ }).Count -eq 0
if (-not $allShardsReady) {
    Write-Output "Downloading IQ3_XXS shards from $repo at $revision (85.20 GB)."
    & $hf.Source download $repo $firstName $secondName $visionName --revision $revision --local-dir $modelDir
    if ($LASTEXITCODE -ne 0) {
        [Console]::Error.WriteLine('HF_DOWNLOAD_FAILED: Confirm network access and approval for the gated OrcaRouter repository, then retry.')
        exit 23
    }
}
if (-not (Test-Path -LiteralPath (Join-Path $modelDir $visionName)) -or (Get-Item -LiteralPath (Join-Path $modelDir $visionName)).Length -ne $visionBytes) {
    Write-Output "Downloading the IQ3_XXS Vision projector from $repo at $revision."
    & $hf.Source download $repo $visionName --revision $revision --local-dir $modelDir
    if ($LASTEXITCODE -ne 0) {
        [Console]::Error.WriteLine('HF_DOWNLOAD_FAILED: Confirm network access and approval for the gated OrcaRouter repository, then retry.')
        exit 23
    }
}
foreach ($shard in $shards) {
    $path = Join-Path $modelDir $shard.Name
    if (-not (Test-Path -LiteralPath $path) -or (Get-Item -LiteralPath $path).Length -ne $shard.Bytes) {
        throw "Downloaded shard size does not match the Hub metadata: $($shard.Name)"
    }
}
$visionPath = Join-Path $modelDir $visionName
if ((Get-Item -LiteralPath $visionPath).Length -ne $visionBytes) { throw 'Downloaded OrcaRouter Vision projector size does not match the pinned Hub metadata.' }

Write-Output 'Converting OrcaRouter IQ3_XXS projections into the Strata-compatible pack.'
Remove-Item Env:\STRATA_GGUF_PY -ErrorAction SilentlyContinue
& $python (Join-Path $root 'tools\iq_pack.py') --gguf (Join-Path $modelDir $firstName) --out $packDir --compat-bf16
if ($LASTEXITCODE -ne 0) { throw "Strata IQ pack conversion failed (exit $LASTEXITCODE)" }

$config = [ordered]@{
    exe = (Join-Path $root 'engine\strata.exe')
    args = @(
        '--pack', $packDir,
        '--native', (Join-Path $modelDir $firstName),
        '--ple-gguf', (Join-Path $modelDir $firstName),
        '--expert-profile', (Join-Path $root 'data\expert-profile.bin'),
        '--expert-cache', 'auto', '--prefill', '512', '--spec', '4', '--spec-min-p', '0.5',
        '--mtp', $mtpDir, '--max-context', '32768', '--kv', 'int8'
    )
    cwd = $root
    tokenizer = (Join-Path $packDir 'tokenizer')
    model_name = 'orcarouter-qwen3.8-flash-next-uncensored-iq3_xxs'
    log = (Join-Path $root 'strata-orca-iq3_xxs.log')
    lib_dirs = @((Join-Path $root '.venv\Lib\site-packages\nvidia\cu13\bin\x86_64'))
    port = 8082
    gpu = 0
    gpus_asked = $true
}
$tempConfig = "$configPath.tmp"
[System.IO.File]::WriteAllText($tempConfig, ($config | ConvertTo-Json -Depth 8), [System.Text.UTF8Encoding]::new($false))
Move-Item -LiteralPath $tempConfig -Destination $configPath -Force
$visionConfigPath = Join-Path $root 'strata-orca-iq3_xxs-vision.json'
$visionConfig = [ordered]@{}; foreach ($key in $config.Keys) { $visionConfig[$key] = $config[$key] }
$visionArgs = @($config.args)
$contextIndex = [array]::IndexOf($visionArgs, '--max-context')
if ($contextIndex -lt 0) { throw 'OrcaRouter base config has no context setting.' }
$visionArgs[$contextIndex + 1] = '131072'
$visionConfig.args = $visionArgs + @('--vision', '--vram-reserve-mib', '700')
$visionConfig.vision = [ordered]@{
    exe = (Join-Path $root 'engine\strata-vision.exe')
    mmproj = $visionPath
    model = (Join-Path $modelDir $firstName)
    gpu = $true
    max_tokens = 1024
}
if (-not (Test-Path -LiteralPath $visionConfig.vision.exe)) { throw "Strata Vision engine is missing: $($visionConfig.vision.exe)" }
$visionTempConfig = "$visionConfigPath.tmp"
[System.IO.File]::WriteAllText($visionTempConfig, ($visionConfig | ConvertTo-Json -Depth 8), [System.Text.UTF8Encoding]::new($false))
Move-Item -LiteralPath $visionTempConfig -Destination $visionConfigPath -Force
Write-Output "OrcaRouter Uncensored IQ3_XXS is prepared for 32K text and 128K Vision OPM sessions: $configPath and $visionConfigPath"
