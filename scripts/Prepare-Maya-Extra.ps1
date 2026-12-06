param(
  [Parameter(Mandatory=$true)][ValidateSet('minimaxmayaXS','inkling2small')][string]$Model
)
$ErrorActionPreference = 'Stop'
$root = 'C:\Apps\ProjectMaya'
$python = Join-Path $root '.venv\Scripts\python.exe'
$script = Join-Path $root 'maya.py'
if (-not (Test-Path -LiteralPath $python)) { throw "Project Maya Python environment is missing: $python" }
if (-not (Test-Path -LiteralPath $script)) { throw "Project Maya setup program is missing: $script" }
$env:PYTHONIOENCODING = 'utf-8'
$env:MAYA_MODELS_DIR = 'D:\Maya-data\models'
if ($Model -eq 'minimaxmayaXS') {
  $args = @('--setup','--model','minimax-maya-xs','--mm3-quant','gguf-xs','--models-dir','D:\Maya-data\models','--context','32768','--download-model','--no-start','--yes','--plain')
} else {
  $source = Get-Content -LiteralPath $script -Raw
  if ($source -notmatch 'IK2_SMALL_MODEL_NAME\s*=\s*"inkling-2-small"') { throw 'The installed Project Maya source does not support Inkling 2 Small. Update Maya before setup.' }
  $args = @('--setup','--model','inkling-2-small-iq1_s-mix','--models-dir','D:\Maya-data\models','--context','32768','--download-model','--no-start','--yes','--plain','--force-fit')
}
Push-Location $root
try { & $python $script @args; if ($LASTEXITCODE -ne 0) { throw "Project Maya setup exited with code $LASTEXITCODE" } }
finally { Pop-Location }
