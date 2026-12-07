'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const net = require('node:net');
const { getGpuStatus } = require('./gpu');

const MODEL = 'qwen3.8-flash-next-iq2_xs';
const MODEL_IQ3 = 'qwen3.8-flash-next-iq3_xxs';
const MODEL_ORCA_IQ3 = 'orcarouter-qwen3.8-flash-next-uncensored-iq3_xxs';
const MODEL_ORCA_IQ2_XXS = 'orcarouter-qwen3.8-flash-next-uncensored-iq2_xxs';
const QUANT_STATE_FILE = path.join(__dirname, 'data', 'strata-quant.json');
const QUANT_SETUP_PID_FILE = path.join(__dirname, 'data', 'strata-iq3xxs-setup.pid');
const ORCA_STATE_FILE = path.join(__dirname, 'data', 'strata-uncensored-setup-state.json');
const ORCA_MODELS_DIR = 'D:\\Maya-data\\models\\OrcaRouter-Qwen3.8-Flash-Next-Uncensored-IQ3_XXS';
const ORCA_SHARDS = [
  ['Qwen3.8-Flash-Next-Uncensored-IQ3_XXS-00001-of-00002.gguf', 44637691008],
  ['Qwen3.8-Flash-Next-Uncensored-IQ3_XXS-00002-of-00002.gguf', 40564977024]
];
const ORCA_PACK = 'D:\\Strata-data\\packs\\orca-iq3_xxs';
const ORCA_CONFIG = 'C:\\Apps\\Strata\\terminal\\strata-orca-iq3_xxs.json';
const ORCA_VISION_CONFIG = 'C:\\Apps\\Strata\\terminal\\strata-orca-iq3_xxs-vision.json';
const ORCA_IQ2_STATE_FILE = path.join(__dirname, 'data', 'strata-uncensored-iq2xxs-setup-state.json');
const ORCA_IQ2_MODELS_DIR = 'D:\\Maya-data\\models\\OrcaRouter-Qwen3.8-Flash-Next-Uncensored-IQ2_XXS';
const ORCA_IQ2_SHARDS = [
  ['Qwen3.8-Flash-Next-Uncensored-IQ2_XXS-00001-of-00002.gguf', 44615966944],
  ['Qwen3.8-Flash-Next-Uncensored-IQ2_XXS-00002-of-00002.gguf', 30232371488]
];
const ORCA_IQ2_PACK = 'D:\\Strata-data\\packs\\orca-iq2_xxs';
const ORCA_IQ2_VISION_CONFIG = 'C:\\Apps\\Strata\\terminal\\strata-orca-iq2_xxs-vision.json';
const ORCA_IQ2_MMPROJ = 'D:\\Maya-data\\models\\OrcaRouter-Qwen3.8-Flash-Next-Uncensored-IQ3_XXS\\mmproj-Qwen3.8-Flash-Next-Uncensored-F16.gguf';
const ORCA_IQ2_MIN_FREE_RAM_BYTES = 47 * 1024 * 1024 * 1024;
const ORCA_IQ2_CONTEXT = 131072;
const ORCA_MMPROJ = path.join(ORCA_MODELS_DIR, 'mmproj-Qwen3.8-Flash-Next-Uncensored-F16.gguf');
const ORCA_CONTEXT = 32768;
const ORCA_VISION_CONTEXT = 131072;
const ORCA_MIN_FREE_RAM_BYTES = 52 * 1024 * 1024 * 1024;
const MAYA_ROOT = 'C:\\Apps\\ProjectMaya';
const MAYA_MODELS = 'D:\\Maya-data\\models';
const MAYA_STATE_FILE = path.join(__dirname, 'data', 'maya-extra-setup-state.json');
const MAYA_EXTRA_MODELS = {
  minimaxmayaXS: { id: 'minimaxflash', title: 'MiniMax-M3.1-Flash / Maya-XS 32K', config: 'maya-minimax-maya-xs.json', modelName: 'minimax-m3.1-flash', expectedBytes: 92997076736, contextWindow: 32768, vision: true },
  inkling2small: { id: 'inkling2small', title: 'Inkling 2 Small / Maya-IK2 32K', config: 'maya-inkling-2-small.json', modelName: 'inkling-2-small', expectedBytes: 133823950016, contextWindow: 32768, vision: true }
};
const DEEPSEEK_CONFIG = path.join(MAYA_ROOT, 'maya-ds4.json');
const DEEPSEEK_MODEL_DIR = 'D:\\ProjectMaya\\Models\\DeepSeek-V4.1-Flash-1017-GGUF';
const MAYA_DATA = path.join(__dirname, 'data');
const MAYA_VISION_DIR = path.join(MAYA_MODELS, 'Maya-XS-IQ1_S', 'vision');
const MAYA_VISION_FILES = [
  ['mmproj-GLM-5.3-Flash-F16.gguf', '3627575df16bd152db0f3fd7e488d270b33f3a9e6c7fa3b1b8ac381faafde882'],
  ['GLM-5.3-Flash-vocab.gguf', '8f53cb1bd2e631c14ef413e3284735d9e53f3c508d07a6f609e705b487105912']
];
const MAYA_QUANT = 'Maya-XS-IQ1_S';
const MAYA_MODEL = 'glm-5.3-flash';
const MAYA_CONTEXT = 131072;
const MAYA_FILES = [
  ['GLM-5.3-Flash-Maya-XS-IQ1_S-00001-of-00002.gguf', '711b427e55fa6da1cbe28933eb00174424f6201f0210b5e4a216d5e33b6222c7'],
  ['GLM-5.3-Flash-Maya-XS-IQ1_S-00002-of-00002.gguf', 'a9841bc37abef5e3e5bc84e49e753b67f7e249098e8e9bc3dd17415104112885']
];
const VARIANTS = {
  strata128k: { name: 'Qwen3.8-Flash-Next / Strata 128K (Vision なし)', startScript: 'Start-Strata-Managed.ps1', stopScript: 'Stop-Strata-Managed.ps1', port: 18082, inferenceModel: MODEL, contextWindow: 131072, vision: false },
  strata128kvision: { name: 'Qwen3.8-Flash-Next Uncensored / OrcaRouter IQ2_XXS 128K (Vision)', startScript: 'Start-Strata-Uncensored-IQ2XXS-Vision-Managed.ps1', stopScript: 'Stop-Strata-Managed.ps1', port: 18082, inferenceModel: MODEL_ORCA_IQ2_XXS, contextWindow: ORCA_IQ2_CONTEXT, vision: true, orca: true, orcaIQ2: true, orcaVision: true, minFreeMiB: 22000 },
  strata128kuncensored: { name: 'Qwen3.8-Flash-Next Uncensored / OrcaRouter IQ3_XXS 32K', startScript: 'Start-Strata-Uncensored-Managed.ps1', stopScript: 'Stop-Strata-Managed.ps1', port: 18082, inferenceModel: MODEL_ORCA_IQ3, contextWindow: ORCA_CONTEXT, vision: false, orca: true, minFreeMiB: 22000 },
  strata128kuncensoredvision: { name: 'Qwen3.8-Flash-Next Uncensored / OrcaRouter IQ2_XXS 128K (Vision)', startScript: 'Start-Strata-Uncensored-IQ2XXS-Vision-Managed.ps1', stopScript: 'Stop-Strata-Managed.ps1', port: 18082, inferenceModel: MODEL_ORCA_IQ2_XXS, contextWindow: ORCA_IQ2_CONTEXT, vision: true, orca: true, orcaIQ2: true, orcaVision: true, minFreeMiB: 22000 },
  qwen38: { name: 'Qwen3.8-27B', startScript: 'Start-Qwen38-SGLang.ps1', stopScript: 'Stop-Qwen38-SGLang.ps1', port: 30000, inferenceModel: 'qwen3.8-27b', contextWindow: 65536, vision: false },
  qwen3coder: { name: 'Qwen3-Coder-30B', startScript: 'Start-Qwen3Coder-SGLang.ps1', stopScript: 'Stop-Qwen3Coder-SGLang.ps1', port: 30001, inferenceModel: 'qwen3-coder-30b', contextWindow: 65536, vision: false },
  glm53flash: { name: 'GLM-5.3-Flash / Project Maya Maya-XS 128K (Vision なし)', api: 'maya', startScript: 'Start-Maya-Managed.ps1', stopScript: 'Stop-Maya-Managed.ps1', port: 8080, inferenceModel: MAYA_MODEL, contextWindow: MAYA_CONTEXT, vision: false, minFreeMiB: 24576, startupTries: 600 },
  glm53flashvision: { name: 'GLM-5.3-Flash / Project Maya Maya-XS 128K (Vision あり)', api: 'maya', startScript: 'Start-Maya-Managed.ps1', stopScript: 'Stop-Maya-Managed.ps1', port: 8080, inferenceModel: MAYA_MODEL, contextWindow: MAYA_CONTEXT, vision: true, minFreeMiB: 24576, startupTries: 600 },
  deepseekflashvision: { name: 'DeepSeek-V4.1-Flash / Project Maya Maya-XS 64K (Vision あり)', api: 'maya', startScript: 'Start-DeepSeek-Managed.ps1', stopScript: 'Stop-DeepSeek-Managed.ps1', port: 8080, inferenceModel: 'deepseek-v4.1-flash', contextWindow: 65536, vision: true, minFreeMiB: 24576, startupTries: 600 },
  minimaxflash: { name: 'MiniMax-M3.1-Flash / Project Maya Maya-XS 32K (Vision あり)', api: 'maya', startScript: 'Start-Maya-Extra-Managed.ps1', stopScript: 'Stop-Maya-Extra-Managed.ps1', port: 8080, inferenceModel: 'minimax-m3.1-flash', contextWindow: 32768, vision: true, minFreeMiB: 24576, startupTries: 600 },
  inkling2small: { name: 'Inkling 2 Small / Project Maya Maya-IK2 32K (Vision あり; hardware blocked)', api: 'maya', startScript: 'Start-Maya-Extra-Managed.ps1', stopScript: 'Stop-Maya-Extra-Managed.ps1', port: 8080, inferenceModel: 'inkling-2-small', contextWindow: 32768, vision: true, minFreeMiB: 24576, startupTries: 600, experimental: true },
  // Judge-only model served by Flide in WSL.  Whisper and the reranker stay loaded
  // next to it (fp8 weights, ~18 GB), so the session never pauses them.
  // 3090: Q2_0 128K configuration (q2_0-128k.json; same 131072 setup as k128, verified in #80).
  qfnq2: { name: 'Qwen3.8-Flash-Next / Strata Q2_0 128K (3090・Vision なし)', api: 'strata-q2', startScript: 'Start-Strata-Q2-Managed.ps1', stopScript: 'Stop-Strata-Q2-Managed.ps1', port: 8080, inferenceModel: 'qwen3.8-flash-next-q2_0', contextWindow: 131072, vision: false, minFreeMiB: 20000, startupTries: 300 },
  qfnsc117q2: { name: 'Qwen3.8-Flash-Next SC117 Abliterated / Strata Q2_0 32K (3090)', api: 'strata-q2', startScript: 'Start-Strata-SC117-Q2-Managed.ps1', stopScript: 'Stop-Strata-SC117-Q2-Managed.ps1', port: 8080, inferenceModel: 'qwen3.8-flash-next-sc117-abliterated-q2_0', contextWindow: 32768, vision: false, minFreeMiB: 20000, startupTries: 300 },
  onejev9b: { name: 'OneJev 9B', startScript: 'Start-OneJev-Flide.ps1', stopScript: 'Stop-OneJev-Flide.ps1', port: 8083, inferenceModel: 'onejev1.6-9b', contextWindow: 16384, vision: false,
    api: 'systemone', inferencePort: 8082, pauseAux: false, minFreeMiB: 20000, startupTries: 90 }
};
// `api` is public catalog metadata consumed by NAS clients. Project Maya is
// only the local backend/runtime; its external OPM route is OpenAI-compatible.
// Strata Q2_0 (3090) is likewise a local backend type behind the OpenAI-compatible gateway.
const apiOf = (variant) => variant.api === 'maya' || variant.api === 'strata-q2' ? 'openai' : (variant.api || 'openai');
const inferencePortOf = (variant) => variant.inferencePort || 8082;

// What is installed on this PC. A model is listed only when its files exist here, so
// the 5090 never offers the 3090's Q2_0 build and the 3090 never offers 5090-only models.
const STRATA_TERMINAL = 'C:\\Apps\\Strata\\terminal';
const STRATA_CONFIGS = {
  IQ2_XS: { text: 'strata-iq2_xs.json', vision: 'strata-iq2_xs-vision-128k.json' },
  IQ3_XXS: { text: 'strata-iq3_xxs.json', vision: 'strata-iq3_xxs-vision-128k.json' }
};
// Same prerequisites Start-Strata-Q2-Managed.ps1 checks before launching.
const Q2_FILES = ['C:\\Users\\omik\\AppData\\Local\\Strata\\launch\\q2_0-128k.json',
  'F:\\Strata\\terminal\\current\\python\\python.exe', 'F:\\Strata\\terminal\\0.1.69\\serve\\server.py'];
const WSL_DISTRO = 'Ubuntu-22.04-RAG';
const WSL_VARIANTS = ['qwen38', 'qwen3coder', 'onejev9b'];
const INSTALL_CACHE_MS = 15000;
// Reads the registry rather than the distro's files: touching \\wsl$ would boot a stopped WSL VM.
function wslDistroInstalled(name) {
  try {
    const out = require('node:child_process').execFileSync('reg.exe',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss', '/s', '/v', 'DistributionName'],
      { windowsHide: true, timeout: 5000, encoding: 'utf8' });
    return out.split(/\r?\n/).some((line) => line.trim().split(/\s+/).at(-1) === name);
  } catch { return false; }
}
const pausesAux = (variant) => variant.pauseAux !== false;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fault = (status, code, message) => Object.assign(new Error(message), { status, code });

function script(file, quant, extraArgs = []) {
  return new Promise((resolve, reject) => execFile('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, ...(quant ? ['-Quant', quant] : []), ...extraArgs.filter(Boolean)],
    { windowsHide: true, timeout: 45000 }, (error, stdout, stderr) =>
      error ? reject(new Error(String(stderr || stdout || error.message).trim())) : resolve()));
}

function createModelSessions({ stateFile, scriptsDir, gpuServices, sglangServices, presence, sleepGuard, policyReady,
  readStrataStatus, readSglangStatus, isStrataPortOpen, runScript = script, readGpuStatus = getGpuStatus,
  checkOllamaGpu = async () => {}, log = () => {}, startQuantSetupRunner = async () => {}, startOrcaSetupRunner = async () => {},
  startMayaSetupRunner = async () => { throw new Error('Project Maya setup runner is unavailable'); },
  startMayaVisionSetupRunner = async () => { throw new Error('Project Maya Vision setup runner is unavailable'); },
  startMayaExtraSetupRunner = async () => { throw new Error('Project Maya model setup runner is unavailable'); }, startOrcaIQ2SetupRunner = async () => { throw new Error('OrcaRouter IQ2_XXS setup runner is unavailable'); },
  detectInstallation = null }) {
  let current = null;
  let timer = null;
  let serial = Promise.resolve();
  let strataQuant = 'IQ2_XS';
  let quantSetup = { state: 'idle', output: '', error: null, started_at: null };
  let orcaSetup = { state: 'idle', output: '', error: null, started_at: null };
  let orcaIQ2Setup = { state: 'idle', output: '', error: null, started_at: null };
  let mayaSetup = { state: 'idle', output: '', error: null, started_at: null };
  let mayaVisionSetup = { state: 'idle', output: '', error: null, started_at: null };
  let mayaExtraSetup = { state: 'idle', model: null, output: '', error: null, started_at: null };
  try { mayaExtraSetup = { ...mayaExtraSetup, ...JSON.parse(fs.readFileSync(MAYA_STATE_FILE, 'utf8')) }; } catch { /* first use */ }
  try { mayaVisionSetup = { ...mayaVisionSetup, ...JSON.parse(fs.readFileSync(path.join(MAYA_DATA, 'maya-vision-setup-state.json'), 'utf8')) }; } catch { /* first use */ }
  try {
    const saved = JSON.parse(fs.readFileSync(QUANT_STATE_FILE, 'utf8'));
    if (['IQ2_XS', 'IQ3_XXS'].includes(saved.quant)) strataQuant = saved.quant;
  } catch { /* default quant */ }
  try { orcaSetup = { ...orcaSetup, ...JSON.parse(fs.readFileSync(ORCA_STATE_FILE, 'utf8')) }; } catch { /* first setup */ }
  try { orcaIQ2Setup = { ...orcaIQ2Setup, ...JSON.parse(fs.readFileSync(ORCA_IQ2_STATE_FILE, 'utf8')) }; } catch { /* first setup */ }
  const isStrata = (id) => Boolean(VARIANTS[id] && id.startsWith('strata'));
  const usesQuantSelector = (id) => id === 'strata128k';
  const inferenceModelFor = (id) => usesQuantSelector(id)
    ? (strataQuant === 'IQ3_XXS' ? MODEL_IQ3 : MODEL)
    : VARIANTS[id]?.inferenceModel;
  function orcaSettings() {
    const shards = ORCA_SHARDS.map(([name]) => path.join(ORCA_MODELS_DIR, name));
    const modelDownloaded = ORCA_SHARDS.every(([name, size], index) => {
      try { return fs.statSync(shards[index]).size === size; } catch { return false; }
    });
    const packReady = ['dense.bin', 'index.txt', 'native_experts.txt', 'compat-bf16.json', 'tokenizer\\vocab.json', 'tokenizer\\chat_template.jinja']
      .every((name) => fs.existsSync(path.join(ORCA_PACK, name)));
    const mtpReady = ['experts.bin', 'draft_vocab.bin'].every((name) => fs.existsSync(path.join('D:\\Strata-data', 'mtp', 'rt', name)));
    const prepared = modelDownloaded && packReady && mtpReady && fs.existsSync(ORCA_CONFIG);
    const visionDownloaded = (() => { try { return fs.statSync(ORCA_MMPROJ).size === 907543296; } catch { return false; } })();
    let visionConfig = null;
    try { visionConfig = JSON.parse(fs.readFileSync(ORCA_VISION_CONFIG, 'utf8')); } catch { /* vision config not generated */ }
    const visionContextIndex = Array.isArray(visionConfig?.args) ? visionConfig.args.indexOf('--max-context') : -1;
    const visionPrepared = prepared && visionDownloaded && visionConfig?.args?.includes('--vision') &&
      visionContextIndex >= 0 && Number(visionConfig.args[visionContextIndex + 1]) === ORCA_VISION_CONTEXT &&
      visionConfig.vision?.mmproj === ORCA_MMPROJ && visionConfig.vision?.model === shards[0] &&
      fs.existsSync(visionConfig.vision?.exe || '');
    const freeRamBytes = os.freemem();
    const freeRamGiB = Math.round(freeRamBytes / (1024 ** 3) * 10) / 10;
    const memoryGatePassed = freeRamBytes >= ORCA_MIN_FREE_RAM_BYTES;
    const memoryReason = memoryGatePassed ? null : `IQ3_XXS Vision requires at least 52 GiB free RAM; currently ${freeRamGiB} GiB is available`;
    const downloadedBytes = ORCA_SHARDS.reduce((sum, [name]) => {
      try { return sum + fs.statSync(path.join(ORCA_MODELS_DIR, name)).size; } catch { return sum; }
    }, 0);
    return { model: 'strata128kuncensored', name: VARIANTS.strata128kuncensored.name, repository: 'orcarouter/Qwen3.8-Flash-Next-Uncensored-GGUF', revision: '98eb3357afd966c25cadd082c7f830eafde7aa52', quant: 'IQ3_XXS', context_window: ORCA_CONTEXT,
      model_downloaded: modelDownloaded, prepared, vision_downloaded: visionDownloaded, vision_prepared: visionPrepared,
      vision_file: ORCA_MMPROJ, vision_expected_bytes: 907543296, vision_context_window: ORCA_VISION_CONTEXT, downloaded_bytes: downloadedBytes,
      free_ram_gib: freeRamGiB, min_free_ram_gib: 52, memory_gate_passed: memoryGatePassed, memory_reason: memoryReason,
      vision_memory_gate_passed: memoryGatePassed, vision_memory_reason: memoryReason,
      expected_bytes: ORCA_SHARDS.reduce((sum, [, size]) => sum + size, 0), models_dir: ORCA_MODELS_DIR, setup: orcaSetup };
  }
  function orcaIQ2Settings() {
    const shards = ORCA_IQ2_SHARDS.map(([name]) => path.join(ORCA_IQ2_MODELS_DIR, name));
    const modelDownloaded = ORCA_IQ2_SHARDS.every(([name, size], index) => {
      try { return fs.statSync(shards[index]).size === size; } catch { return false; }
    });
    const packReady = ['dense.bin', 'index.txt', 'native_experts.txt', 'compat-bf16.json', 'tokenizer\\vocab.json', 'tokenizer\\chat_template.jinja']
      .every((name) => fs.existsSync(path.join(ORCA_IQ2_PACK, name)));
    let visionConfig = null;
    try { visionConfig = JSON.parse(fs.readFileSync(ORCA_IQ2_VISION_CONFIG, 'utf8')); } catch { /* not prepared */ }
    const visionDownloaded = (() => { try { return fs.statSync(ORCA_IQ2_MMPROJ).size === 907543296; } catch { return false; } })();
    const contextIndex = Array.isArray(visionConfig?.args) ? visionConfig.args.indexOf('--max-context') : -1;
    const specIndex = Array.isArray(visionConfig?.args) ? visionConfig.args.indexOf('--spec') : -1;
    const visionPrepared = modelDownloaded && packReady && visionDownloaded && visionConfig?.args?.includes('--vision') && contextIndex >= 0 &&
      specIndex >= 0 && Number(visionConfig.args[specIndex + 1]) >= 2 &&
      Number(visionConfig.args[contextIndex + 1]) === ORCA_IQ2_CONTEXT && visionConfig.vision?.mmproj === ORCA_IQ2_MMPROJ &&
      visionConfig.vision?.model === shards[0] && visionConfig.model_name === MODEL_ORCA_IQ2_XXS &&
      fs.existsSync(visionConfig.vision?.exe || '');
    const freeRamBytes = os.freemem();
    const freeRamGiB = Math.round(freeRamBytes / (1024 ** 3) * 10) / 10;
    const memoryGatePassed = freeRamBytes >= ORCA_IQ2_MIN_FREE_RAM_BYTES;
    const memoryReason = memoryGatePassed ? null : `IQ2_XXS Vision startup gate is 47 GiB free RAM; currently ${freeRamGiB} GiB is available`;
    const downloadedBytes = ORCA_IQ2_SHARDS.reduce((sum, [name]) => {
      try { return sum + fs.statSync(path.join(ORCA_IQ2_MODELS_DIR, name)).size; } catch { return sum; }
    }, 0);
    return { model: 'strata128kuncensoredvision', name: VARIANTS.strata128kuncensoredvision.name,
      repository: 'orcarouter/Qwen3.8-Flash-Next-Uncensored-GGUF', revision: '3e4e21135b75cdd1ad8a0ca18f575d340887ded9',
      quant: 'IQ2_XXS', context_window: ORCA_IQ2_CONTEXT, model_downloaded: modelDownloaded,
      prepared: visionPrepared, vision_downloaded: visionDownloaded, vision_prepared: visionPrepared,
      vision_file: ORCA_IQ2_MMPROJ, vision_expected_bytes: 907543296, vision_context_window: ORCA_IQ2_CONTEXT,
      downloaded_bytes: downloadedBytes, expected_bytes: ORCA_IQ2_SHARDS.reduce((sum, [, size]) => sum + size, 0),
      models_dir: ORCA_IQ2_MODELS_DIR, free_ram_gib: freeRamGiB, min_free_ram_gib: 47,
      memory_gate_passed: memoryGatePassed, memory_reason: memoryReason,
      vision_memory_gate_passed: memoryGatePassed, vision_memory_reason: memoryReason, setup: orcaIQ2Setup };
  }
  async function startOrcaSetup() {
    if (orcaSetup.state === 'running' || orcaIQ2Setup.state === 'running') throw fault(409, 'setup_running', 'OrcaRouter Uncensored setup is already running');
    if (current && current.state !== 'idle') throw fault(409, 'session_conflict', 'Release the active model session before setup');
    if (orcaSettings().prepared) throw fault(409, 'setup_complete', 'OrcaRouter Uncensored IQ3_XXS is already prepared');
    const services = await sglangServices.status();
    if (services.operation !== 'idle' || services.models.some((model) => model.running))
      throw fault(409, 'gpu_busy', 'Stop the running model before OrcaRouter Uncensored setup');
    if (await portOpen()) throw fault(409, 'gpu_busy', 'Stop the running Strata backend before setup');
    const nks = presence.getSnapshot().nks;
    if (nks.status !== 'ok' || !nks.response?.work_hold_until || Date.parse(nks.response.work_hold_until) <= Date.now())
      throw fault(409, 'work_hold_required', 'Register and verify an OPM work declaration before setup');
    await checkOllamaGpu();
    orcaSetup = { state: 'running', output: '', error: null, started_at: new Date().toISOString() };
    fs.mkdirSync(path.dirname(ORCA_STATE_FILE), { recursive: true });
    fs.writeFileSync(ORCA_STATE_FILE, JSON.stringify(orcaSetup, null, 2));
    sleepGuard.setSessionActive(true);
    void (async () => {
      try {
        await startOrcaSetupRunner((line) => {
          orcaSetup.output = (orcaSetup.output + line + '\n').slice(-12000);
          fs.writeFileSync(ORCA_STATE_FILE, JSON.stringify(orcaSetup, null, 2));
        });
        orcaSetup = { ...orcaSetup, state: 'complete' };
      } catch (error) {
        const output = String(orcaSetup.output || '');
        const friendly = output.includes('HF_ACCESS_REQUIRED')
          ? 'Hugging Face CLI にログインし、OrcaRouter の gated リポジトリへのアクセスを承認してから再実行してください。'
          : output.includes('HF_DOWNLOAD_FAILED')
            ? 'Hugging Face から取得できませんでした。リポジトリのアクセス承認とネットワークを確認して再実行してください。'
            : error.message;
        orcaSetup = { ...orcaSetup, state: 'failed', output: friendly === error.message ? orcaSetup.output : friendly, error: friendly };
      }
      finally {
        fs.writeFileSync(ORCA_STATE_FILE, JSON.stringify(orcaSetup, null, 2));
        sleepGuard.setSessionActive(false);
      }
    })();
    return orcaSettings();
  }
  async function startOrcaIQ2Setup() {
    if (orcaSetup.state === 'running' || orcaIQ2Setup.state === 'running') throw fault(409, 'setup_running', 'OrcaRouter Uncensored setup is already running');
    if (current && current.state !== 'idle') throw fault(409, 'session_conflict', 'Release the active model session before setup');
    if (orcaIQ2Settings().prepared) throw fault(409, 'setup_complete', 'OrcaRouter IQ2_XXS Vision is already prepared');
    const services = await sglangServices.status();
    if (services.operation !== 'idle' || services.models.some((model) => model.running))
      throw fault(409, 'gpu_busy', 'Stop the running model before OrcaRouter IQ2_XXS setup');
    if (await portOpen()) throw fault(409, 'gpu_busy', 'Stop the running Strata backend before setup');
    const nks = presence.getSnapshot().nks;
    if (nks.status !== 'ok' || !nks.response?.work_hold_until || Date.parse(nks.response.work_hold_until) <= Date.now())
      throw fault(409, 'work_hold_required', 'Register and verify an OPM work declaration before setup');
    await checkOllamaGpu();
    orcaIQ2Setup = { state: 'running', output: '', error: null, started_at: new Date().toISOString() };
    fs.mkdirSync(path.dirname(ORCA_IQ2_STATE_FILE), { recursive: true });
    fs.writeFileSync(ORCA_IQ2_STATE_FILE, JSON.stringify(orcaIQ2Setup, null, 2));
    sleepGuard.setSessionActive(true);
    void (async () => {
      try {
        await startOrcaIQ2SetupRunner((line) => {
          orcaIQ2Setup.output = (orcaIQ2Setup.output + line + '\n').slice(-12000);
          fs.writeFileSync(ORCA_IQ2_STATE_FILE, JSON.stringify(orcaIQ2Setup, null, 2));
        });
        orcaIQ2Setup = { ...orcaIQ2Setup, state: 'complete' };
      } catch (error) {
        const output = String(orcaIQ2Setup.output || '');
        const friendly = output.includes('HF_ACCESS_REQUIRED')
          ? 'Hugging Face CLI にログインし、OrcaRouter の gated リポジトリへのアクセスを承認してから再実行してください。'
          : output.includes('HF_DOWNLOAD_FAILED')
            ? 'Hugging Face から取得できませんでした。リポジトリのアクセス承認とネットワークを確認して再実行してください。'
            : error.message;
        orcaIQ2Setup = { ...orcaIQ2Setup, state: 'failed', output: friendly === error.message ? orcaIQ2Setup.output : friendly, error: friendly };
      }
      finally {
        fs.writeFileSync(ORCA_IQ2_STATE_FILE, JSON.stringify(orcaIQ2Setup, null, 2));
        sleepGuard.setSessionActive(false);
      }
    })();
    return orcaIQ2Settings();
  }
  function setStrataQuant(value) {
    if (!['IQ2_XS', 'IQ3_XXS'].includes(value)) throw fault(400, 'bad_request', 'Unsupported Strata quantization');
    if (current && current.state !== 'idle') throw fault(409, 'session_conflict', 'Release the active model session before changing Strata quantization');
    if (value === 'IQ3_XXS' && !quantSettings().prepared) throw fault(409, 'quant_not_prepared', 'IQ3_XXS setup has not completed');
    if (!quantSettings().choices.includes(value)) throw fault(409, 'quant_not_prepared', `${value} is not installed on this PC`);
    strataQuant = value;
    invalidateInstallation();
    fs.mkdirSync(path.dirname(QUANT_STATE_FILE), { recursive: true });
    fs.writeFileSync(QUANT_STATE_FILE, JSON.stringify({ quant: value, updated_at: new Date().toISOString() }, null, 2));
    return quantSettings();
  }
  function quantSettings() {
    const modelsDir = path.join('D:\\Strata-data', 'models', 'IQ3_XXS');
    const firstPart = path.join(modelsDir, 'Qwen3.8-Flash-Next-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf.part');
    const firstShard = path.join(modelsDir, 'Qwen3.8-Flash-Next-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf');
    const secondPart = path.join(modelsDir, 'Qwen3.8-Flash-Next-GSQ-RCO-IQ3_XXS-00002-of-00002.gguf.part');
    const secondShard = path.join(modelsDir, 'Qwen3.8-Flash-Next-GSQ-RCO-IQ3_XXS-00002-of-00002.gguf');
    const prepared = fs.existsSync(path.join('D:\\Strata-data', 'packs', 'iq3_xxs', 'tokenizer')) &&
      fs.existsSync(firstShard) && fs.existsSync(secondShard) &&
      fs.existsSync(path.join('C:\\Apps\\Strata\\terminal', 'strata-iq3_xxs.json')) &&
      fs.existsSync(path.join('C:\\Apps\\Strata\\terminal', 'strata-iq3_xxs-vision-128k.json'));
    let setup = quantSetup;
    if (setup.state === 'idle') {
      try {
        const pid = Number(fs.readFileSync(QUANT_SETUP_PID_FILE, 'utf8'));
        process.kill(pid, 0);
        setup = { ...setup, state: 'running', output: 'IQ3_XXS model and Strata pack setup is running' };
      } catch { /* no active external setup */ }
    }
    if (setup.state === 'idle' && (fs.existsSync(firstPart) || fs.existsSync(secondPart))) {
      const shard = fs.existsSync(firstPart) ? firstPart : secondPart;
      const size = fs.statSync(shard).size;
      const target = shard === firstPart ? 47.04 : 28.76;
      setup = { ...setup, state: 'running', output: `Downloading shard ${shard === firstPart ? 1 : 2}: ${(size / 1e9).toFixed(2)} / ${target} GB` };
    }
    // Only quantizations that are on this PC can be chosen; the dashboard hides the selector when one or none is.
    const choices = Object.entries(STRATA_CONFIGS)
      .filter(([quant, files]) => fs.existsSync(path.join(STRATA_TERMINAL, files.text)) && (quant !== 'IQ3_XXS' || prepared))
      .map(([quant]) => quant);
    return { selected: strataQuant, prepared, setup, choices,
      present: choices.length > 0 || setup.state !== 'idle' || fs.existsSync(modelsDir) };
  }
  function mayaSettings() {
    const modelDir = path.join(MAYA_MODELS, MAYA_QUANT);
    const files = MAYA_FILES.map(([name]) => path.join(modelDir, name));
    const downloadedBytes = files.reduce((total, file) => total + (fs.existsSync(file) ? fs.statSync(file).size : 0), 0);
    let verified = false;
    try {
      const marker = JSON.parse(fs.readFileSync(path.join(modelDir, '.opm-verified.json'), 'utf8'));
      verified = marker.revision === '6728cf78a5b198a6a6f84b7fb88956a17ec56521' &&
        MAYA_FILES.every(([name, sha256]) => marker.files?.[name] === sha256 && fs.existsSync(path.join(modelDir, name)));
    } catch { /* model download has not been verified yet */ }
    const modelDownloaded = verified;
    const config = path.join(MAYA_ROOT, 'maya-maya-xs-iq1_s.json');
    const basePrepared = modelDownloaded && fs.existsSync(config) && fs.existsSync(path.join(MAYA_ROOT, '.venv', 'Scripts', 'python.exe')) &&
      fs.existsSync(path.join(MAYA_ROOT, 'build', 'maya.exe'));
    const visionConfig = path.join(MAYA_ROOT, 'maya-maya-xs-iq1_s-vision.json');
    let visionMarker = null;
    try { visionMarker = JSON.parse(fs.readFileSync(path.join(MAYA_VISION_DIR, '.opm-verified.json'), 'utf8')); } catch { /* setup has not verified images yet */ }
    const visionFiles = visionMarker?.files && MAYA_VISION_FILES.every(([name, hash]) =>
      visionMarker.files[name] === hash && fs.existsSync(path.join(MAYA_VISION_DIR, name)));
    if (mayaVisionSetup.state === 'running' && visionFiles && fs.existsSync(path.join(MAYA_ROOT, 'build-vision', 'bin', 'maya-vision.exe')) && fs.existsSync(path.join(MAYA_ROOT, 'maya-glm-maya-xs.json'))) {
      try {
        const generated = JSON.parse(fs.readFileSync(path.join(MAYA_ROOT, 'maya-glm-maya-xs.json'), 'utf8'));
        if (generated.vision) {
          fs.copyFileSync(path.join(MAYA_ROOT, 'maya-glm-maya-xs.json'), path.join(MAYA_ROOT, 'maya-maya-xs-iq1_s-vision.json'));
          mayaVisionSetup = { ...mayaVisionSetup, state: 'complete', output: `${mayaVisionSetup.output}\nVision config finalized after monitor restart` };
          fs.writeFileSync(path.join(MAYA_DATA, 'maya-vision-setup-state.json'), JSON.stringify(mayaVisionSetup, null, 2));
        }
      } catch { /* incomplete setup remains running for recovery */ }
    }
    const visionPrepared = basePrepared && visionFiles && fs.existsSync(visionConfig) &&
      fs.existsSync(path.join(MAYA_ROOT, 'build-vision', 'bin', 'maya-vision.exe'));
    return { model: 'glm53flash', name: VARIANTS.glm53flash.name, model_downloaded: modelDownloaded, prepared: basePrepared,
      variants: {
        glm53flash: { name: VARIANTS.glm53flash.name, prepared: basePrepared },
        glm53flashvision: { name: VARIANTS.glm53flashvision.name, prepared: visionPrepared, files_verified: visionFiles }
      },
      downloaded_bytes: downloadedBytes, expected_bytes: 73400000000, setup: mayaSetup, vision_setup: mayaVisionSetup,
      models_dir: modelDir, context_window: MAYA_CONTEXT };
  }
  function deepSeekSettings() {
    let config = null;
    try { config = JSON.parse(fs.readFileSync(DEEPSEEK_CONFIG, 'utf8')); } catch { /* not prepared */ }
    const packArg = config?.args?.findIndex((value) => value === '--pack') ?? -1;
    const pack = packArg >= 0 ? config.args[packArg + 1] : null;
    const contextArg = config?.args?.findIndex((value) => value === '--max-context') ?? -1;
    const context = contextArg >= 0 ? Number(config.args[contextArg + 1]) : 0;
    const visionOff = config?.args?.some((value, index) => value === '--vision' && config.args[index + 1] === 'off');
    const prepared = config?.model_name === 'deepseek-v4.1-flash' && config?.port === 8080 && context === 65536 && !visionOff &&
      Boolean(config.exe && fs.existsSync(config.exe)) && Boolean(pack && fs.existsSync(pack)) &&
      fs.existsSync(path.join(pack || '', 'tokenizer')) && fs.existsSync(path.join(DEEPSEEK_MODEL_DIR, 'vision', 'vision.bin'));
    return { model: 'deepseekflashvision', name: VARIANTS.deepseekflashvision.name, prepared,
      model_dir: DEEPSEEK_MODEL_DIR, pack, context_window: context, vision: !visionOff };
  }
  function mayaExtraSettings() {
    return Object.fromEntries(Object.entries(MAYA_EXTRA_MODELS).map(([key, model]) => {
      const configPath = path.join(MAYA_ROOT, model.config);
      let config = null;
      try { config = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch { /* not prepared */ }
      const installer = config?.installer || {};
      const modelDir = installer.model_dir || (key === 'minimaxmayaXS'
        ? path.join(MAYA_MODELS, 'MiniMax-M3.1-Flash-Maya-XS')
        : path.join(MAYA_MODELS, 'Inkling-2-Small'));
      const expectedFiles = key === 'minimaxmayaXS'
        ? [['MiniMax-M3.1-Flash-Maya-XS-IQ1_S-00001-of-00002.gguf', 47846435136], ['MiniMax-M3.1-Flash-Maya-XS-IQ1_S-00002-of-00002.gguf', 45138103520], ['MiniMax-M3.1-Flash-Maya-XS-maya-indexers.bin', 12538080]]
        : [['Inkling-2-Small-IQ1_S-mix-00001-of-00003.gguf', 44265834752], ['Inkling-2-Small-IQ1_S-mix-00002-of-00003.gguf', 44967140320], ['Inkling-2-Small-IQ1_S-mix-00003-of-00003.gguf', 40509324448], ['Inkling-2-Small-MTP-BF16.gguf', 3423427936], ['mmproj-Inkling-2-Small-F16.gguf', 658222560]];
      const modelDownloaded = expectedFiles.every(([file, size]) => {
        try { return fs.statSync(path.join(modelDir, file)).size === size; } catch { return false; }
      });
      const prepared = config?.model_name === model.modelName && config?.port === 8080 && Boolean(config.exe && fs.existsSync(config.exe)) && Boolean(installer.model_dir && fs.existsSync(installer.model_dir));
      const inklingCompatible = key !== 'inkling2small'; // Maya's current hardware verdict requires about 130 GB total RAM+VRAM; this host has ~94 GiB.
      return [key, { model: model.id, name: model.title, model_name: model.modelName, prepared, model_downloaded: modelDownloaded, model_dir: modelDir, config: configPath,
        runtime_supported: key !== 'inkling2small' || (fs.existsSync(path.join(MAYA_ROOT, 'maya.py')) && fs.readFileSync(path.join(MAYA_ROOT, 'maya.py'), 'utf8').includes('IK2_SMALL_MODEL_NAME = "inkling-2-small"')),
        compatible: inklingCompatible,
        reason: inklingCompatible ? null : 'Maya setup refuses this PC: Inkling 2 Small needs about 130 GB total RAM+VRAM (about 97 GB RAM with this 32 GB GPU); this PC has 62 GB RAM.',
        expected_bytes: model.expectedBytes, context_window: config?.args?.includes('--context') ? Number(config.args[config.args.indexOf('--context') + 1]) : model.contextWindow,
        setup: mayaExtraSetup.model === key ? mayaExtraSetup : { state: 'idle', output: '', error: null, started_at: null } }];
    }));
  }
  // present: something of this model is on disk (show it, with its setup progress).
  // prepared: everything needed to start it is there (it can be selected and is offered to the NAS).
  function probeInstallation() {
    const exists = (file) => fs.existsSync(file);
    const iq3 = quantSettings();
    const strataQuants = iq3.choices;
    const strataVisionQuants = Object.entries(STRATA_CONFIGS)
      .filter(([quant, files]) => exists(path.join(STRATA_TERMINAL, files.vision)) && (quant !== 'IQ3_XXS' || iq3.prepared))
      .map(([quant]) => quant);
    const orca = orcaSettings();
    const orcaIQ2 = orcaIQ2Settings();
    const maya = mayaSettings();
    const deepseek = deepSeekSettings();
    const extra = mayaExtraSettings();
    const wsl = wslDistroInstalled(WSL_DISTRO);
    const families = {
      strata: Boolean(iq3.present) || strataVisionQuants.length > 0,
      orca: exists(ORCA_MODELS_DIR) || orca.downloaded_bytes > 0 || orcaSetup.state !== 'idle' || orcaIQ2.downloaded_bytes > 0 || orcaIQ2Setup.state !== 'idle',
      maya: maya.downloaded_bytes > 0 || maya.model_downloaded || mayaSetup.state !== 'idle',
      deepseek: exists(DEEPSEEK_MODEL_DIR) || exists(DEEPSEEK_CONFIG),
      mayaExtra: Object.values(extra).some((model) => exists(model.model_dir) || exists(model.config)) || mayaExtraSetup.state !== 'idle',
      q2: Q2_FILES.every(exists),
      wsl
    };
    const strataPrepared = (list) => list.includes(strataQuant);
    const variants = {
      strata128k: { present: families.strata, prepared: strataPrepared(strataQuants) },
      strata128kvision: { present: Boolean(orcaIQ2.model_downloaded) || orcaIQ2Setup.state !== 'idle', prepared: Boolean(orcaIQ2.vision_prepared) },
      strata128kuncensored: { present: families.orca, prepared: Boolean(orca.prepared) },
      strata128kuncensoredvision: { present: Boolean(orcaIQ2.model_downloaded) || orcaIQ2Setup.state !== 'idle', prepared: Boolean(orcaIQ2.vision_prepared) },
      glm53flash: { present: families.maya, prepared: Boolean(maya.variants?.glm53flash?.prepared) },
      glm53flashvision: { present: families.maya, prepared: Boolean(maya.variants?.glm53flashvision?.prepared) },
      deepseekflashvision: { present: families.deepseek, prepared: Boolean(deepseek.prepared) },
      minimaxflash: { present: exists(extra.minimaxmayaXS.model_dir) || exists(extra.minimaxmayaXS.config), prepared: Boolean(extra.minimaxmayaXS.prepared) },
      inkling2small: { present: exists(extra.inkling2small.model_dir) || exists(extra.inkling2small.config), prepared: Boolean(extra.inkling2small.prepared) },
      qfnq2: { present: families.q2, prepared: families.q2 },
      qfnsc117q2: { present: exists('F:/Strata/data-local/models/SC117_Q2_0/Qwen3.8-Flash-Next-GSQ-RCO-abliterated-Q2_0-00001-of-00002.gguf'),
        prepared: exists('F:/Strata/data-local/packs/sc117_q2_0/native_experts.txt') && exists('C:/Users/omik/AppData/Local/Strata/launch/sc117-abliterated-q2_0-32k.json') }
    };
    for (const id of WSL_VARIANTS) {
      const ready = wsl && exists(path.join(scriptsDir, VARIANTS[id].startScript));
      variants[id] = { present: ready, prepared: ready };
    }
    return { variants, families, strata_quants: [...new Set([...strataQuants, ...strataVisionQuants])] };
  }
  let installCache = null;
  function installation() {
    // A setup starting or finishing changes what is installed, so it refreshes the cache at once.
    const setups = [quantSetup, orcaSetup, mayaSetup, mayaVisionSetup, mayaExtraSetup].map((setup) => setup.state).join();
    if (!installCache || installCache.setups !== setups || Date.now() - installCache.at > INSTALL_CACHE_MS)
      installCache = { at: Date.now(), setups, value: detectInstallation ? detectInstallation() : probeInstallation() };
    return installCache.value;
  }
  // Call after a setup finishes or the Strata quant changes so the lists update at once.
  const invalidateInstallation = () => { installCache = null; };
  const variantInstall = (id) => installation().variants[id] || { present: false, prepared: false };
  async function startMayaExtraSetup(key) {
    const model = MAYA_EXTRA_MODELS[key];
      if (!model) throw fault(400, 'bad_model', 'Unknown Project Maya model');
    return queue(async () => {
      if (key === 'inkling2small' && !mayaExtraSettings()[key]?.compatible)
        throw fault(409, 'hardware_incompatible', mayaExtraSettings()[key]?.reason || 'Inkling 2 Small does not fit this PC');
      if (!mayaExtraSettings()[key]?.model_downloaded) throw fault(409, 'model_not_downloaded', `${model.title} model shards are not downloaded yet`);
      if (current && current.state !== 'idle') throw fault(409, 'session_conflict', 'Release the active model session before Maya setup');
      if (mayaSetup.state === 'running' || mayaVisionSetup.state === 'running' || mayaExtraSetup.state === 'running') throw fault(409, 'setup_running', 'A Project Maya setup is already running');
      const hold = presence.getSnapshot().nks;
      if (hold.status !== 'ok' || !hold.response?.work_hold_until || Date.parse(hold.response.work_hold_until) <= Date.now()) throw fault(409, 'work_hold_required', 'Register and verify an OPM work declaration before Maya setup');
      const services = await sglangServices.status();
      if (services.operation !== 'idle' || services.models.some((model) => model.running) || await isPortOpen(8080) || await portOpen()) throw fault(409, 'gpu_busy', 'Stop the running model before Project Maya setup');
      await checkOllamaGpu();
      const cards = await readGpuStatus();
      if (!cards?.length || cards.some((card) => card.freeMiB < 24576)) throw fault(409, 'gpu_busy', 'Project Maya setup needs 24 GiB free GPU memory');
      mayaExtraSetup = { state: 'running', model: key, output: '', error: null, started_at: new Date().toISOString() };
      fs.mkdirSync(MAYA_DATA, { recursive: true }); fs.writeFileSync(MAYA_STATE_FILE, JSON.stringify(mayaExtraSetup, null, 2));
      sleepGuard.setSessionActive(true);
      void (async () => {
        try {
          await startMayaExtraSetupRunner(key, (line) => { mayaExtraSetup = { ...mayaExtraSetup, output: (mayaExtraSetup.output + line + '\\n').slice(-12000) }; fs.writeFileSync(MAYA_STATE_FILE, JSON.stringify(mayaExtraSetup, null, 2)); });
          mayaExtraSetup = { ...mayaExtraSetup, state: 'complete' };
        } catch (error) { mayaExtraSetup = { ...mayaExtraSetup, state: 'failed', error: error.message }; }
        finally { fs.writeFileSync(MAYA_STATE_FILE, JSON.stringify(mayaExtraSetup, null, 2)); sleepGuard.setSessionActive(false); }
      })();
      return mayaExtraSettings();
    });
  }
  async function startMayaSetup() {
    return queue(async () => {
      if (mayaVisionSetup.state === 'running') throw fault(409, 'setup_running', 'Project Maya Vision setup is already running');
      if (mayaSetup.state === 'running' || mayaVisionSetup.state === 'running' || mayaExtraSetup.state === 'running') throw fault(409, 'setup_running', 'Project Maya setup is already running');
      if (mayaSettings().prepared) throw fault(409, 'setup_complete', 'Project Maya Maya-XS is already prepared');
      if (!mayaSettings().model_downloaded) throw fault(409, 'model_not_downloaded', 'Download and verify both Maya-XS model shards first');
      if (current && current.state !== 'idle') throw fault(409, 'session_conflict', 'Release the active model session before setup');
      const services = await sglangServices.status();
      if (services.operation !== 'idle' || services.models.some((model) => model.running))
        throw fault(409, 'gpu_busy', 'Stop the running model before Project Maya setup');
      if (await portOpen() || await isPortOpen(8080)) throw fault(409, 'gpu_busy', 'Stop the running model before Project Maya setup');
      await checkOllamaGpu();
      const cards = await readGpuStatus();
      if (!cards || !cards.length || cards[0].freeMiB < 24576)
        throw fault(409, 'gpu_busy', 'Project Maya setup needs the GPU to be released first');
      mayaSetup = { state: 'running', output: '', error: null, started_at: new Date().toISOString() };
      sleepGuard.setSessionActive(true);
      void (async () => {
        try {
          await startMayaSetupRunner((line) => { mayaSetup.output = (mayaSetup.output + line + '\n').slice(-12000); });
          mayaSetup = { ...mayaSetup, state: 'complete' };
        } catch (error) { mayaSetup = { ...mayaSetup, state: 'failed', error: error.message }; }
        finally { sleepGuard.setSessionActive(false); }
      })();
      return mayaSettings();
    });
  }
  async function startMayaVisionSetup() {
    return queue(async () => {
      const settings = mayaSettings();
      if (!settings.prepared) throw fault(409, 'model_not_prepared', 'Prepare Maya text mode first');
      if (settings.variants.glm53flashvision.prepared) throw fault(409, 'setup_complete', 'Maya Vision is already prepared');
      if (mayaVisionSetup.state === 'running' || mayaSetup.state === 'running') throw fault(409, 'setup_running', 'Project Maya setup is already running');
      if (current && current.state !== 'idle') throw fault(409, 'session_conflict', 'Release the active model session before setup');
      const services = await sglangServices.status();
      if (services.operation !== 'idle' || services.models.some((model) => model.running)) throw fault(409, 'gpu_busy', 'Stop the running model before Project Maya Vision setup');
      if (await portOpen() || await isPortOpen(8080)) throw fault(409, 'gpu_busy', 'Stop the running model before Project Maya Vision setup');
      await checkOllamaGpu();
      const cards = await readGpuStatus();
      if (!cards || !cards.length || cards[0].freeMiB < 24576) throw fault(409, 'gpu_busy', 'Project Maya Vision setup needs at least 24576 MiB free on GPU 0');
      mayaVisionSetup = { state: 'running', output: '', error: null, started_at: new Date().toISOString() };
      fs.mkdirSync(MAYA_DATA, { recursive: true });
      fs.writeFileSync(path.join(MAYA_DATA, 'maya-vision-setup-state.json'), JSON.stringify(mayaVisionSetup, null, 2));
      sleepGuard.setSessionActive(true);
      void (async () => {
        try { await startMayaVisionSetupRunner((line) => { mayaVisionSetup.output = (mayaVisionSetup.output + line + '\n').slice(-12000); fs.writeFileSync(path.join(MAYA_DATA, 'maya-vision-setup-state.json'), JSON.stringify(mayaVisionSetup, null, 2)); });
          mayaVisionSetup = { ...mayaVisionSetup, state: 'complete' };
        } catch (error) { mayaVisionSetup = { ...mayaVisionSetup, state: 'failed', error: error.message }; }
        finally { fs.writeFileSync(path.join(MAYA_DATA, 'maya-vision-setup-state.json'), JSON.stringify(mayaVisionSetup, null, 2)); sleepGuard.setSessionActive(false); }
      })();
      return mayaSettings();
    });
  }
  async function startQuantSetup() {
      if (mayaSetup.state === 'running' || mayaVisionSetup.state === 'running' || mayaExtraSetup.state === 'running') throw fault(409, 'setup_running', 'Project Maya setup is already running');
    if (quantSetup.state === 'running') throw fault(409, 'setup_running', 'IQ3_XXS setup is already running');
    if (current && current.state !== 'idle') throw fault(409, 'session_conflict', 'Release the active model session before setup');
    const services = await sglangServices.status();
    if (services.operation !== 'idle' || services.models.some((model) => model.running))
      throw fault(409, 'gpu_busy', 'Stop the other managed model before setup');
    if (await portOpen()) throw fault(409, 'gpu_busy', 'Stop the running Strata backend before setup');
    await checkOllamaGpu();
    quantSetup = { state: 'running', output: '', error: null, started_at: new Date().toISOString() };
    void (async () => {
      try { await startQuantSetupRunner((line) => { quantSetup.output = (quantSetup.output + line + '\n').slice(-12000); });
        quantSetup = { ...quantSetup, state: 'complete' };
      } catch (error) { quantSetup = { ...quantSetup, state: 'failed', error: error.message }; }
    })();
    return quantSettings();
  }
  try { current = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { /* first start */ }
  function save() {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    const temp = `${stateFile}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(current));
    fs.renameSync(temp, stateFile);
  }
  function queue(fn) {
    const result = serial.then(fn, fn);
    serial = result.catch(() => {});
    return result;
  }
  function schedule() {
    if (timer) clearTimeout(timer);
    if (!current || ['idle', 'failed'].includes(current.state)) return;
    const delay = Math.max(0, Date.parse(current.expires_at) - Date.now());
    timer = setTimeout(() => { release(current.session_id).catch((error) => log('session expiry cleanup:', error.message)); }, delay);
    timer.unref();
  }
  async function defaultStrataStatus() {
    try {
      const response = await fetch('http://127.0.0.1:18082/v1/status', { signal: AbortSignal.timeout(1800) });
      return response.ok ? await response.json() : null;
    } catch { return null; }
  }
  async function isPortOpen(port) {
    return new Promise((resolve) => {
      const socket = net.connect({ host: '127.0.0.1', port });
      socket.setTimeout(600);
      socket.once('connect', () => { socket.destroy(); resolve(true); });
      socket.once('timeout', () => { socket.destroy(); resolve(false); });
      socket.once('error', () => { socket.destroy(); resolve(false); });
    });
  }
  async function sglangStatus(variant) {
    try {
      const health = await fetch(`http://127.0.0.1:${variant.port}/health`, { signal: AbortSignal.timeout(1800) });
      if (!health.ok) return null;
      const models = await fetch(`http://127.0.0.1:${variant.port}/v1/models`, { signal: AbortSignal.timeout(1800) });
      if (!models.ok) return null;
      const catalog = await models.json();
      const info = await fetch(`http://127.0.0.1:${variant.port}/server_info`, { signal: AbortSignal.timeout(1800) });
      if (!info.ok) return null;
      const runtime = await info.json();
      const context = Number(runtime.context_length);
      const capacity = Number(runtime.max_total_num_tokens);
      return { ready: catalog.data?.some((item) => item.id === variant.inferenceModel) &&
        context === variant.contextWindow && capacity >= variant.contextWindow,
        context: { max_positions: context },
        vision: { enabled: false, available: false } };
    } catch { return null; }
  }
  // Strata Q2_0 reports /health without an API key. images:true only says the engine can take images.
  async function strataQ2Status(variant) {
    try {
      const response = await fetch(`http://127.0.0.1:${variant.port}/health`, { signal: AbortSignal.timeout(1800) });
      if (!response.ok) return null;
      const health = await response.json();
      return { ready: health.status === 'ok' && health.loaded === true && health.model === variant.inferenceModel && Number(health.max_context) === variant.contextWindow,
        context: { max_positions: Number(health.max_context) }, vision: { enabled: false, available: false } };
    } catch { return null; }
  }
  async function mayaStatus(variant) {
    try {
      const response = await fetch(`http://127.0.0.1:${variant.port}/health`, { signal: AbortSignal.timeout(1800) });
      if (!response.ok) return null;
      const health = await response.json();
      const images = health.images === true;
      return { ready: health.status === 'ok' && health.model === variant.inferenceModel && Number(health.max_context) === variant.contextWindow && images === variant.vision,
        context: { max_positions: Number(health.max_context) }, vision: { enabled: images, available: images } };
    } catch { return null; }
  }
  // Ready only once OneJev has actually answered a judgement, not on a bare TCP/health check.
  async function systemoneStatus(variant) {
    try {
      const response = await fetch(`http://127.0.0.1:${variant.port}/v1/systemone`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(5000),
        body: JSON.stringify({ model: variant.inferenceModel, state: { question: '冷蔵庫の在庫を調べたい' },
          questions: { best: { type: 'choice', instructions: '質問の答えに最も近い項目を選ぶ。',
            criteria: { 0: '冷蔵庫 — 食品の在庫管理', 1: 'ゴルフ — スコアの記録' } } } }) });
      if (!response.ok) return null;
      const probabilities = (await response.json()).answers?.best?.probabilities;
      const values = [probabilities?.[0], probabilities?.[1]];
      if (!values.every((value) => typeof value === 'number' && value >= 0 && value <= 1)) return null;
      return { ready: true, context: { max_positions: variant.contextWindow }, vision: { enabled: false, available: false } };
    } catch { return null; }
  }
  const effectiveStatus = readStrataStatus || defaultStrataStatus;
  const portOpen = isStrataPortOpen || (() => new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port: 18082 });
    socket.setTimeout(600);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('timeout', () => { socket.destroy(); resolve(false); });
    socket.once('error', () => { socket.destroy(); resolve(false); });
  }));
  function view() {
    if (!current) return null;
    const { session_id, state, model, expires_at, error, error_code, effective_model, context, vision } = current;
    return { session_id, state, model, expires_at, ready: state === 'ready', error: error || null,
      error_code: error_code || null,
      effective_model: effective_model || null, context: context || null, vision: vision || null };
  }
  function models() {
    // The NAS is offered only what can start on this PC; a running session stays listed regardless.
    return { object: 'list', data: Object.entries(VARIANTS).filter(([id]) => variantInstall(id).prepared || current?.model === id).map(([id, variant]) => ({
      id, object: 'model', owned_by: 'ollama-pc-monitor',
      name: variant.name, vision: variant.vision,
      context_window: variant.contextWindow,
      inference_model: inferenceModelFor(id),
      api: apiOf(variant), inference_port: inferencePortOf(variant),
      ...(variant.orca ? { prepared: variant.orcaVision
        ? (variant.orcaIQ2 ? orcaIQ2Settings().vision_prepared : orcaSettings().vision_prepared)
        : orcaSettings().prepared,
        compatible: variant.orcaVision
          ? (variant.orcaIQ2 ? orcaIQ2Settings().vision_memory_gate_passed : orcaSettings().vision_memory_gate_passed)
          : orcaSettings().memory_gate_passed,
        ...(variant.orcaVision ? { warning: variant.orcaIQ2 ? orcaIQ2Settings().vision_memory_reason : orcaSettings().vision_memory_reason } : {}) } : {}),
      ...(id === 'minimaxflash' ? { prepared: mayaExtraSettings().minimaxmayaXS?.prepared, compatible: true,
        warning: '32K contextで準備済みです。全重みはRAM+VRAMに収まらず、SSD読み込みで低速になる可能性があります' } : {}),
      ...(id === 'inkling2small' ? { prepared: mayaExtraSettings().inkling2small?.prepared, compatible: mayaExtraSettings().inkling2small?.compatible, experimental: true,
        warning: mayaExtraSettings().inkling2small?.reason } : {}),
      session_state: current?.model === id ? current.state : 'idle',
      ready: current?.model === id && current.state === 'ready'
    })) };
  }
  async function cleanUp() {
    if (!current) return;
    current.state = 'stopping'; save();
    // Stop only the model owned by this session.
    await runScript(path.join(scriptsDir, VARIANTS[current.model].stopScript));
    const restored = current.paused_services;
    if (restored) await gpuServices.resume();
    current.state = 'idle'; current.error = null; current.restored = restored; save(); schedule();
    sleepGuard.setSessionActive(false);
  }
  async function release(id) {
    return queue(async () => {
      if (!current || current.session_id !== id) throw fault(404, 'session_not_found', 'Unknown session');
      const released = () => ({ state: 'idle', stopped_by_session: [],
        restored: current.restored ? ['whisper', 'rerank'] : [] });
      if (current.state === 'idle') return released();
      try { await cleanUp(); return released(); }
      catch (error) { current.state = 'failed'; current.error = error.message; save();
        throw fault(500, 'stop_failed', error.message); }
    });
  }
  async function preflight() {
    if (mayaSetup.state === 'running' || mayaVisionSetup.state === 'running' || mayaExtraSetup.state === 'running')
      throw fault(409, 'setup_running', 'Project Maya setup is running');
    if (current && current.state !== 'idle') throw fault(409, 'session_conflict', 'Previous model session must be released');
    if (!policyReady()) throw fault(503, 'policy_blocked', 'External session power policy is unavailable');
    const presenceState = presence.getSnapshot();
    if (presenceState.nks.status !== 'ok') throw fault(503, 'policy_blocked', 'NKS power policy is unavailable');
    if (presenceState.nks.response?.work_hold_until && Date.parse(presenceState.nks.response.work_hold_until) > Date.now())
      throw fault(409, 'human_work_hold', 'Local work declaration is active');
    if (presenceState.local.busy) throw fault(409, 'gpu_busy', 'Local inference is active');
    await checkOllamaGpu();
    const models = await sglangServices.status();
    if (models.operation !== 'idle' || models.models.some((model) => model.running))
      throw fault(409, 'gpu_busy', 'Another managed model is active');
    if (await effectiveStatus() || await portOpen() || await isPortOpen(8080)) throw fault(409, 'gpu_busy', 'A managed model backend port is already occupied');
    const gpu = await gpuServices.getStatus();
    if (!gpu.supported || gpu.taskError || gpu.services.some((service) => service.running === null))
      throw fault(503, 'state_unavailable', 'Auxiliary task state is unavailable');
    const holdUntil = gpuServices.getSnapshot().holdUntil;
    if (holdUntil && Date.parse(holdUntil) > Date.now())
      throw fault(409, 'human_work_hold', 'Auxiliary services are held by a local declaration');
  }
  async function availability() {
    const checked_at = new Date().toISOString();
    try {
      await preflight();
      return { available: true, code: null, message: null, http_status: null, retry_after_s: null, checked_at };
    } catch (error) {
      return { available: false, code: error.code || 'state_unavailable', message: error.message,
        http_status: error.status || 503, retry_after_s: 30, checked_at };
    }
  }
  async function create(input) {
    if (!Object.hasOwn(VARIANTS, input?.model) || !Number.isInteger(input.ttl_seconds) || input.ttl_seconds < 60 || input.ttl_seconds > 3600 ||
        typeof input.request_id !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(input.request_id))
      throw fault(400, 'bad_request', 'model, ttl_seconds, or request_id is invalid');
    return queue(async () => {
      if (current?.request_id === input.request_id && current.state !== 'idle') {
        if (current.model !== input.model) throw fault(409, 'session_conflict', 'Request ID belongs to another model');
        return view();
      }
      const installed = variantInstall(input.model);
      if (!installed.present) throw fault(404, 'model_not_installed', `${VARIANTS[input.model].name} is not installed on this PC`);
      if (!installed.prepared) throw fault(409, 'model_not_prepared', `${VARIANTS[input.model].name} is not prepared on this PC. Run its setup from the dashboard first.`);
      await preflight();
      const orcaForModel = VARIANTS[input.model]?.orcaIQ2 ? orcaIQ2Settings() : orcaSettings();
      if (VARIANTS[input.model]?.orca && !(VARIANTS[input.model]?.orcaVision ? orcaForModel.vision_prepared : orcaForModel.prepared))
        throw fault(409, 'model_not_prepared', `${VARIANTS[input.model].name} is not prepared. Run its setup from the dashboard first.`);
      if (VARIANTS[input.model]?.orcaVision && !orcaForModel.vision_memory_gate_passed)
        throw fault(409, 'insufficient_memory', orcaForModel.vision_memory_reason);
      if (VARIANTS[input.model]?.api === 'maya') {
        const mayaVariant = VARIANTS[input.model];
        const extraKey = input.model === 'minimaxflash' ? 'minimaxmayaXS' : input.model === 'inkling2small' ? 'inkling2small' : null;
        const prepared = extraKey ? mayaExtraSettings()[extraKey]?.prepared
          : input.model.startsWith('deepseek') ? deepSeekSettings().prepared : mayaSettings().variants?.[input.model]?.prepared;
        if (!prepared)
          throw fault(409, 'model_not_prepared', `${mayaVariant.name} is not prepared yet. Run its setup from the dashboard first.`);
        if (await isPortOpen(mayaVariant.port)) throw fault(409, 'gpu_busy', 'Project Maya API port 8080 is already occupied');
      }
      current = { session_id: crypto.randomUUID(), request_id: input.request_id, state: 'starting', model: input.model,
        expires_at: new Date(Date.now() + input.ttl_seconds * 1000).toISOString(), started_at: new Date().toISOString(),
        paused_services: false, error: null };
      save(); schedule(); sleepGuard.setSessionActive(true);
      const result = view();
      void queue(async () => {
        try {
          const variant = VARIANTS[input.model];
          if (pausesAux(variant)) {
            await gpuServices.setWorkHold(Math.ceil(input.ttl_seconds / 60));
            current.paused_services = true; save();
            for (let i = 0; i < 20; i++) {
              const state = await gpuServices.getStatus();
              if (!state.taskError && state.services.every((service) => service.running === false && !service.health)) break;
              if (i === 19) { log('auxiliary services still up after 20s (whisper/rerank); continuing, free-VRAM check decides:', JSON.stringify(state.services)); break; }
              await sleep(1000);
            }
          }
          const gpuMemory = await readGpuStatus();
          if (!gpuMemory || gpuMemory.some((card) => card.freeMiB < (variant.minFreeMiB || 22000)))
            throw fault(409, 'gpu_busy', `GPU memory is not sufficiently free for ${variant.name}`);
          await checkOllamaGpu();
          // Only the WSL2 SGLang backends use the 30000/30001 port proxies.
          // Native Project Maya (8080) and other backends must not require the
          // administrator-only WSL portproxy refresh before they can start.
          if (input.model === 'qwen38' || input.model === 'qwen3coder')
            await runScript(path.join(scriptsDir, 'sync-sglang-portproxy.ps1'));
          const quantForSession = usesQuantSelector(input.model) ? strataQuant : null;
          if (usesQuantSelector(input.model) && quantForSession === 'IQ3_XXS' && !quantSettings().prepared)
            throw fault(409, 'quant_not_prepared', 'IQ3_XXS is not prepared. Use the dashboard setup button first.');
          if (isStrata(input.model)) {
            await runScript(path.join(scriptsDir, variant.startScript), quantForSession);
          } else if (variant.api === 'maya') {
            const extraArgs = ['minimaxflash', 'inkling2small'].includes(input.model)
              ? ['-Model', input.model]
              : input.model === 'glm53flashvision' ? ['-Vision'] : [];
            await runScript(path.join(scriptsDir, variant.startScript), null, extraArgs);
          } else await runScript(path.join(scriptsDir, variant.startScript));
          for (let i = 0; i < (variant.startupTries || (isStrata(input.model) ? 90 : 300)); i++) {
            const status = isStrata(input.model) ? await effectiveStatus()
              : variant.api === 'maya' ? await mayaStatus(variant)
                : variant.api === 'strata-q2' ? await strataQ2Status(variant)
                : variant.api === 'systemone' ? await (readSglangStatus || systemoneStatus)(variant)
                : await (readSglangStatus || sglangStatus)(variant);
            if (isStrata(input.model) && status) {
              const expectedModel = inferenceModelFor(input.model);
              status.ready = status.loaded === true && status.model === expectedModel && status.context?.max_positions === variant.contextWindow &&
                status.vision?.enabled === variant.vision && (!variant.vision || status.vision?.available === true);
            }
            if (status?.ready) {
              if (Date.now() >= Date.parse(current.expires_at)) throw fault(500, 'ready_timeout', 'Session expired during startup');
              current.state = 'ready'; current.effective_model = inferenceModelFor(input.model);
              current.context = status.context || null; current.vision = status.vision || { enabled: false, available: false }; save(); return;
            }
            await sleep(2000);
          }
          throw fault(500, 'ready_timeout', 'Model did not become ready before the startup deadline');
        } catch (error) {
          log('session start failed:', input.model, error.code || 'start_failed', error.message);
          current.state = 'failed'; current.error = error.message; current.error_code = error.code || 'start_failed'; save();
          try { await cleanUp(); } catch (cleanupError) { log('failed start cleanup:', cleanupError.message); }
          current.state = 'failed'; current.error = error.message; current.error_code = error.code || 'start_failed'; save();
        }
      });
      return result;
    });
  }
  async function extend(id, ttl) {
    if (!Number.isInteger(ttl) || ttl < 60 || ttl > 3600) throw fault(400, 'bad_request', 'Invalid ttl_seconds');
    return queue(async () => {
      if (!current || current.session_id !== id) throw fault(404, 'session_not_found', 'Unknown session');
      if (!['starting', 'ready'].includes(current.state)) throw fault(409, 'session_conflict', 'Session is not active');
      if (!policyReady()) throw fault(503, 'policy_blocked', 'NKS external session hold is unavailable');
      if (pausesAux(VARIANTS[current.model])) await gpuServices.setWorkHold(Math.ceil(ttl / 60));
      current.expires_at = new Date(Date.now() + ttl * 1000).toISOString(); save(); schedule();
      return view();
    });
  }
  function get(id) {
    if (!current || current.session_id !== id) throw fault(404, 'session_not_found', 'Unknown session');
    return view();
  }
  if (current && current.state !== 'idle') {
    sleepGuard.setSessionActive(true);
    // A monitor restart cannot prove the NAS still owns the session. Reconcile
    // by stopping the managed process; the NAS can create a fresh session.
    release(current.session_id).catch((error) => log('restart cleanup:', error.message));
  }
  return { availability, create, get, extend, release, models, installation, quantSettings, setStrataQuant, startQuantSetup, orcaSettings, startOrcaSetup, orcaIQ2Settings, startOrcaIQ2Setup, mayaSettings, deepSeekSettings, mayaExtraSettings, startMayaExtraSetup, startMayaSetup, startMayaVisionSetup,
    activeModel: () => current?.state === 'ready' ? current.model : null,
    activeInferenceModel: () => current?.state === 'ready' ? current.effective_model : null,
    hasActive: () => Boolean(current && current.state !== 'idle') };
}

module.exports = { createModelSessions };
