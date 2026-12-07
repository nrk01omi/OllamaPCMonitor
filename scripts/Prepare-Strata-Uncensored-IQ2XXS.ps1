$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new()
$repo = 'orcarouter/Qwen3.8-Flash-Next-Uncensored-GGUF'
$revision = '3e4e21135b75cdd1ad8a0ca18f575d340887ded9'
$root = 'C:\Apps\Strata\terminal'
$python = Join-Path $root '.venv\Scripts\python.exe'
$modelDir = 'D:\Maya-data\models\OrcaRouter-Qwen3.8-Flash-Next-Uncensored-IQ2_XXS'
$packDir = 'D:\Strata-data\packs\orca-iq2_xxs'
$firstName = 'Qwen3.8-Flash-Next-Uncensored-IQ2_XXS-00001-of-00002.gguf'
$secondName = 'Qwen3.8-Flash-Next-Uncensored-IQ2_XXS-00002-of-00002.gguf'
$shards = @(
    @{ Name = $firstName; Bytes = 44615966944 },
    @{ Name = $secondName; Bytes = 30232371488 }
)
$mmproj = 'D:\Maya-data\models\OrcaRouter-Qwen3.8-Flash-Next-Uncensored-IQ3_XXS\mmproj-Qwen3.8-Flash-Next-Uncensored-F16.gguf'
$mmprojBytes = 907543296
$configPath = Join-Path $root 'strata-orca-iq2_xxs-vision.json'

foreach ($path in @($python, (Join-Path $root 'tools\iq_pack.py'), (Join-Path $root 'tools\strata_gguf.py'),
        (Join-Path $root 'data\expert-profile.bin'), (Join-Path $root 'engine\strata-vision.exe'), $mmproj)) {
    if (-not (Test-Path -LiteralPath $path)) { throw "Required Strata setup file is missing: $path" }
}
if ((Get-Item -LiteralPath $mmproj).Length -ne $mmprojBytes) { throw 'OrcaRouter Vision projector size does not match the pinned file.' }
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
    Write-Output "Downloading IQ2_XXS shards from $repo at $revision (74.85 GB)."
    & $hf.Source download $repo $firstName $secondName --revision $revision --local-dir $modelDir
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

Write-Output 'Converting OrcaRouter IQ2_XXS projections into a separate Strata-compatible pack.'
Remove-Item Env:\STRATA_GGUF_PY -ErrorAction SilentlyContinue
& $python (Join-Path $root 'tools\iq_pack.py') --gguf (Join-Path $modelDir $firstName) --out $packDir --compat-bf16
if ($LASTEXITCODE -ne 0) { throw "Strata IQ2_XXS pack conversion failed (exit $LASTEXITCODE)" }

# Omit the optional MTP drafter to keep the IQ2_XXS Vision configuration's RAM use lower.
$config = [ordered]@{
    exe = (Join-Path $root 'engine\strata.exe')
    args = @(
        '--pack', $packDir,
        '--native', (Join-Path $modelDir $firstName),
        '--ple-gguf', (Join-Path $modelDir $firstName),
        '--expert-profile', (Join-Path $root 'data\expert-profile.bin'),
        '--expert-cache', 'auto', '--prefill', '512', '--spec', '4', '--spec-min-p', '0.5', '--max-context', '131072', '--kv', 'int8',
        '--vision', '--vram-reserve-mib', '700'
    )
    cwd = $root
    tokenizer = (Join-Path $packDir 'tokenizer')
    model_name = 'orcarouter-qwen3.8-flash-next-uncensored-iq2_xxs'
    log = (Join-Path $root 'strata-orca-iq2_xxs.log')
    lib_dirs = @((Join-Path $root '.venv\Lib\site-packages\nvidia\cu13\bin\x86_64'))
    port = 8082
    gpu = 0
    gpus_asked = $true
    vision = [ordered]@{
        exe = (Join-Path $root 'engine\strata-vision.exe')
        mmproj = $mmproj
        model = (Join-Path $modelDir $firstName)
        gpu = $true
        max_tokens = 1024
    }
}
$tempConfig = "$configPath.tmp"
[System.IO.File]::WriteAllText($tempConfig, ($config | ConvertTo-Json -Depth 8), [System.Text.UTF8Encoding]::new($false))
Move-Item -LiteralPath $tempConfig -Destination $configPath -Force
Write-Output "OrcaRouter Uncensored IQ2_XXS is prepared for a 128K Vision session: $configPath"
