'use strict';

const fs = require('node:fs');
const { execFile } = require('node:child_process');
const { getGpuStatus } = require('./gpu');

const MODELS = {
  qwen38: { label: 'Qwen3.8-27B', port: 30000, start: 'Start-Qwen38-SGLang.ps1', stop: 'Stop-Qwen38-SGLang.ps1', pidFile: '\\\\wsl$\\Ubuntu-22.04-RAG\\root\\run\\sglang-qwen38.pid' },
  qwen3coder: { label: 'Qwen3-Coder-30B', port: 30001, start: 'Start-Qwen3Coder-SGLang.ps1', stop: 'Stop-Qwen3Coder-SGLang.ps1', pidFile: '\\\\wsl$\\Ubuntu-22.04-RAG\\root\\run\\sglang-qwen3coder.pid' },
  onejev9b: { label: 'OneJev 9B (判定専用)', port: 8083, api: 'systemone', inferenceModel: 'onejev1.6-9b', start: 'Start-OneJev-Flide.ps1', stop: 'Stop-OneJev-Flide.ps1', pidFile: '\\\\wsl$\\Ubuntu-22.04-RAG\\root\\run\\flide-onejev.pid' },
  glm53flash: { label: 'GLM-5.3-Flash / Project Maya Maya-XS 128K (Vision なし)', port: 8080, api: 'maya', inferenceModel: 'glm-5.3-flash', contextWindow: 131072, vision: false, start: 'Start-Maya-Managed.ps1', stop: 'Stop-Maya-Managed.ps1', pidFile: require('node:path').join(__dirname, 'data', 'maya-managed.pid') },
  glm53flashvision: { label: 'GLM-5.3-Flash / Project Maya Maya-XS 128K (Vision あり)', port: 8080, api: 'maya', inferenceModel: 'glm-5.3-flash', contextWindow: 131072, vision: true, start: 'Start-Maya-Managed.ps1', stop: 'Stop-Maya-Managed.ps1', pidFile: require('node:path').join(__dirname, 'data', 'maya-managed.pid') },
  deepseekflashvision: { label: 'DeepSeek-V4.1-Flash / Project Maya Maya-XS 64K (Vision あり)', port: 8080, api: 'maya', inferenceModel: 'deepseek-v4.1-flash', contextWindow: 65536, vision: true, start: 'Start-DeepSeek-Managed.ps1', stop: 'Stop-DeepSeek-Managed.ps1', pidFile: require('node:path').join(__dirname, 'data', 'deepseek-managed.pid') },
  minimaxflash: { label: 'MiniMax-M3.1-Flash / Project Maya Maya-XS 32K (Vision あり)', port: 8080, api: 'maya', inferenceModel: 'minimax-m3.1-flash', contextWindow: 32768, vision: true, start: 'Start-Maya-Extra-Managed.ps1', stop: 'Stop-Maya-Extra-Managed.ps1', pidFile: require('node:path').join(__dirname, 'data', 'maya-extra-managed.pid') },
  inkling2small: { label: 'Inkling 2 Small / Project Maya Maya-IK2 32K (Vision あり; hardware blocked)', port: 8080, api: 'maya', inferenceModel: 'inkling-2-small', contextWindow: 32768, vision: true, start: 'Start-Maya-Extra-Managed.ps1', stop: 'Stop-Maya-Extra-Managed.ps1', pidFile: require('node:path').join(__dirname, 'data', 'maya-extra-managed.pid'), experimental: true },
  strata128k: { label: 'Qwen3.8-Flash-Next / Strata 128K (Vision なし)', port: 18082, vision: false, quantSelector: true, start: 'Start-Strata-Managed.ps1', stop: 'Stop-Strata-Managed.ps1', pidFile: require('node:path').join(__dirname, 'data', 'strata-managed.pid') },
  strata128kvision: { label: 'Qwen3.8-Flash-Next Uncensored / OrcaRouter IQ2_XXS 128K (Vision)', port: 18082, vision: true, contextWindow: 131072, inferenceModel: 'orcarouter-qwen3.8-flash-next-uncensored-iq2_xxs', minFreeMiB: 22000, orca: true, orcaIQ2: true, orcaVision: true, start: 'Start-Strata-Uncensored-IQ2XXS-Vision-Managed.ps1', stop: 'Stop-Strata-Managed.ps1', pidFile: require('node:path').join(__dirname, 'data', 'strata-managed.pid') },
  strata128kuncensored: { label: 'Qwen3.8-Flash-Next Uncensored / OrcaRouter IQ3_XXS 32K', port: 18082, vision: false, contextWindow: 32768, inferenceModel: 'orcarouter-qwen3.8-flash-next-uncensored-iq3_xxs', minFreeMiB: 22000, orca: true, start: 'Start-Strata-Uncensored-Managed.ps1', stop: 'Stop-Strata-Managed.ps1', pidFile: require('node:path').join(__dirname, 'data', 'strata-managed.pid') },
  strata128kuncensoredvision: { label: 'Qwen3.8-Flash-Next Uncensored / OrcaRouter IQ2_XXS 128K (Vision)', port: 18082, vision: true, contextWindow: 131072, inferenceModel: 'orcarouter-qwen3.8-flash-next-uncensored-iq2_xxs', minFreeMiB: 22000, orca: true, orcaIQ2: true, orcaVision: true, start: 'Start-Strata-Uncensored-IQ2XXS-Vision-Managed.ps1', stop: 'Stop-Strata-Managed.ps1', pidFile: require('node:path').join(__dirname, 'data', 'strata-managed.pid') },
  qfnq2: { label: 'Qwen3.8-Flash-Next / Strata Q2_0 128K (3090)', port: 8080, api: 'strata-q2', inferenceModel: 'qwen3.8-flash-next-q2_0', contextWindow: 131072, start: 'Start-Strata-Q2-Managed.ps1', stop: 'Stop-Strata-Q2-Managed.ps1', pidFile: require('node:path').join(__dirname, 'data', 'strata-q2-managed.pid') },
  qfnsc117q2: { label: 'Qwen3.8-Flash-Next SC117 Abliterated / Strata Q2_0 32K (3090)', port: 8080, api: 'strata-q2', inferenceModel: 'qwen3.8-flash-next-sc117-abliterated-q2_0', contextWindow: 32768, start: 'Start-Strata-SC117-Q2-Managed.ps1', stop: 'Stop-Strata-SC117-Q2-Managed.ps1', pidFile: require('node:path').join(__dirname, 'data', 'strata-sc117-q2-managed.pid') }
};

function runScript(script, args = []) {
  return new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, ...args], { windowsHide: true, timeout: 30000 }, (error, stdout, stderr) => {
    if (error) return reject(new Error(String(stderr || stdout || error.message).trim()));
    resolve(String(stdout));
  }));
}

function createSglangServiceManager({ scriptsDir, stateFile, checkOllamaGpu = async () => {}, readGpuStatus = getGpuStatus, getStrataQuant = () => ({ selected: 'IQ2_XS', prepared: false }), getOrcaSettings = () => ({ prepared: false }), getOrcaIQ2Settings = () => ({ prepared: false }), getMayaSettings = () => ({ prepared: false }), getDeepSeekSettings = () => ({ prepared: false }), getMayaExtraSettings = () => ({}), getInstallation = () => null, log = () => {}, onActivityChange = () => {} }) {
  let state = { holdUntil: null, operation: 'idle', selected: null, startedAt: null, lastError: null };
  let timer = null;
  let serial = Promise.resolve();
  try { state = { ...state, ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) }; } catch { /* first start */ }
  const save = () => fs.writeFileSync(stateFile, JSON.stringify(state));
  const reportActivity = (active) => Promise.resolve(onActivityChange(active)).catch((error) => log('sleep guard update failed:', error.message));
  const scheduleStop = () => {
    if (timer) clearTimeout(timer);
    if (!state.holdUntil) return;
    const delay = Date.parse(state.holdUntil) - Date.now();
    if (delay <= 0) return void stopAll({ clearHold: true }).catch((error) => log('expiry stop failed:', error.message));
    timer = setTimeout(() => stopAll({ clearHold: true }).catch((error) => log('expiry stop failed:', error.message)), delay);
    timer.unref();
  };
  const health = async (model) => {
    try {
      if (model.api === 'systemone') {
        // Running means OneJev can actually answer a judgement, not just that the port is open.
        const reply = await fetch(`http://127.0.0.1:${model.port}/v1/systemone`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(3000),
          body: JSON.stringify({ model: model.inferenceModel, state: { question: '冷蔵庫の在庫を調べたい' }, questions: { best: { type: 'choice', instructions: '質問の答えに最も近い項目を選ぶ。', criteria: { 0: '冷蔵庫 — 食品の在庫管理', 1: 'ゴルフ — スコアの記録' } } } }) });
        const probabilities = reply.ok ? (await reply.json()).answers?.best?.probabilities : null;
        return [probabilities?.[0], probabilities?.[1]].every((value) => typeof value === 'number' && value >= 0 && value <= 1);
      }
      const statusPath = model.api === 'maya' || model.vision === undefined ? 'health' : 'v1/status';
      const response = await fetch(`http://127.0.0.1:${model.port}/${statusPath}`, { signal: AbortSignal.timeout(1200) });
      if (!response.ok) return false;
      const status = await response.json();
      if (model.api === 'maya') return status.status === 'ok' && status.model === model.inferenceModel && Number(status.max_context) === model.contextWindow && status.images === model.vision;
      if (model.api === 'strata-q2') return status.status === 'ok' && status.loaded === true && status.model === model.inferenceModel && Number(status.max_context) === model.contextWindow;
      if (model.vision === undefined) return true;
      const expectedModel = model.quantSelector
        ? (getStrataQuant().selected === 'IQ3_XXS' ? 'qwen3.8-flash-next-iq3_xxs' : 'qwen3.8-flash-next-iq2_xs')
        : model.inferenceModel;
      return status.loaded === true && (!expectedModel || status.model === expectedModel) && status.context?.max_positions === (model.contextWindow || 131072) &&
        status.vision?.enabled === model.vision && (!model.vision || status.vision?.available === true);
    } catch { return false; }
  };
  const run = (fn) => { serial = serial.then(fn, fn); return serial; };
  async function status() {
    const maya = getMayaSettings();
    const deepseek = getDeepSeekSettings();
    const mayaExtra = getMayaExtraSettings();
    const orca = getOrcaSettings();
    const orcaIQ2 = getOrcaIQ2Settings();
    // Only models with files on this PC are listed; a running one stays listed so it can be stopped.
    const installed = getInstallation();
    const entries = Object.entries(MODELS).filter(([id]) => !installed || installed.variants[id]?.present || state.selected === id);
    const models = await Promise.all(entries.map(async ([id, model]) => ({ id, label: model.label, port: model.port,
      running: await health(model), ...(id === 'glm53flash' || id === 'glm53flashvision' ? { prepared: Boolean(maya.variants ? maya.variants[id]?.prepared : maya.prepared) } : {}),
      ...(id === 'deepseekflashvision' ? { prepared: Boolean(deepseek.prepared) } : {}),
      ...(id === 'minimaxflash' ? { prepared: Boolean(mayaExtra.minimaxmayaXS?.prepared) } : {}),
      ...(id === 'inkling2small' ? { prepared: Boolean(mayaExtra.inkling2small?.prepared), experimental: true, compatible: Boolean(mayaExtra.inkling2small?.compatible), reason: mayaExtra.inkling2small?.reason } : {}),
      ...(id === 'minimaxflash' ? { compatible: true, reason: '32K contextで準備済みです。全重みはRAM+VRAMに収まらず、SSD読み込みで低速になる可能性があります' } : {}),
      ...(model.orca ? { prepared: Boolean(model.orcaIQ2 ? orcaIQ2.vision_prepared : model.orcaVision ? orca.vision_prepared : orca.prepared),
        compatible: Boolean(model.orcaIQ2 ? orcaIQ2.vision_memory_gate_passed : model.orcaVision ? orca.vision_memory_gate_passed : orca.memory_gate_passed),
        ...((model.orcaIQ2 ? orcaIQ2.vision_memory_reason : model.orcaVision ? orca.vision_memory_reason : orca.memory_reason) ? { reason: model.orcaIQ2 ? orcaIQ2.vision_memory_reason : model.orcaVision ? orca.vision_memory_reason : orca.memory_reason } : {}) } : {}),
      ...(installed?.variants[id] ? { prepared: installed.variants[id].prepared } : {}) })));
    const selected = models.find((model) => model.id === state.selected);
    if (state.operation === 'starting' && selected?.running) {
      state.operation = 'running'; state.lastError = null; save();
    } else if (state.operation === 'starting' && state.startedAt && Date.now() - Date.parse(state.startedAt) > 8 * 1000 && !fs.existsSync(MODELS[state.selected]?.pidFile || '')) {
      state.operation = 'failed'; state.lastError = 'SGLang 起動プロセスが開始されませんでした。停止完了またはポート転送のエラーを確認してください。'; save();
    } else if (state.operation === 'starting' && state.startedAt && Date.now() - Date.parse(state.startedAt) > (state.selected === 'qfnsc117q2' ? 20 : 10) * 60 * 1000) {
      state.operation = 'failed'; state.lastError = '10 分以内に SGLang API が起動しませんでした。ログを確認してください。'; save();
    }
    const active = state.operation === 'starting' || models.some((model) => model.running);
    reportActivity(active);
    return { models, holdUntil: state.holdUntil, operation: state.operation, selected: state.selected, startedAt: state.startedAt, lastError: state.lastError, sleepBlocked: active,
      ...(installed ? { installed: { families: installed.families, strata_quants: installed.strata_quants } } : {}) };
  }
  async function stop(id) {
    const model = MODELS[id];
    if (!model) throw Object.assign(new Error('unknown SGLang model'), { code: 'BAD_REQUEST' });
    await runScript(require('node:path').join(scriptsDir, model.stop));
  }
  async function stopAll({ clearHold = false } = {}) {
    return run(async () => {
      const previous = { operation: state.operation, selected: state.selected };
      const current = await status();
      state.operation = 'stopping'; save();
      const runningIds = new Set(current.models.filter((model) => model.running).map((model) => model.id));
      // A start may still be warming up and not answer health checks yet. Keep
      // stopping that explicitly selected service, and retry stale "stopping"
      // state only when its managed process/port is still present.
      if (previous.selected && ['starting', 'running'].includes(previous.operation)) runningIds.add(previous.selected);
      if (previous.operation === 'stopping' && previous.selected) {
        const model = MODELS[previous.selected];
        const pidFileExists = Boolean(model?.pidFile && fs.existsSync(model.pidFile));
        if (pidFileExists || current.models.some((item) => item.id === previous.selected && item.running))
          runningIds.add(previous.selected);
      }
      const stopScripts = [...new Set(Object.entries(MODELS)
        .filter(([id]) => runningIds.has(id))
        .map(([, model]) => model.stop))];
      await Promise.all(stopScripts.map((script) => runScript(require('node:path').join(scriptsDir, script))));
      if (clearHold) state.holdUntil = null;
      state.operation = 'idle'; state.selected = null; state.startedAt = null; state.lastError = null; save();
      if (timer) { clearTimeout(timer); timer = null; }
      await reportActivity(false);
      return status();
    });
  }
  async function select(id) {
    if (!MODELS[id]) throw Object.assign(new Error('unknown SGLang model'), { code: 'BAD_REQUEST' });
    if (!state.holdUntil || Date.parse(state.holdUntil) <= Date.now()) throw Object.assign(new Error('作業宣言中のみ SGLang モデルを選択できます'), { code: 'NO_WORK_HOLD' });
    return run(async () => {
      if (state.operation === 'starting') {
        if (state.selected === id) return status();
        throw Object.assign(new Error('別モデルの起動処理中です。完了または停止までお待ちください。'), { code: 'STARTING' });
      }
      const current = await status();
      if (state.operation === 'running' && state.selected === id && current.models.find((model) => model.id === id)?.running) return current;
      const installed = getInstallation();
      if (installed && !installed.variants[id]?.prepared)
        throw new Error(`${MODELS[id].label} is not ${installed.variants[id]?.present ? 'prepared' : 'installed'} on this PC`);
      await checkOllamaGpu();
      if (MODELS[id].minFreeMiB) {
        const cards = await readGpuStatus();
        if (!cards?.length || cards.some((card) => card.freeMiB < MODELS[id].minFreeMiB))
          throw new Error(`GPU needs at least ${MODELS[id].minFreeMiB} MiB free for ${MODELS[id].label}`);
      }
      const orcaSettings = MODELS[id].orcaIQ2 ? getOrcaIQ2Settings() : getOrcaSettings();
      if (MODELS[id].orcaVision && !orcaSettings.vision_memory_gate_passed)
        throw Object.assign(new Error(orcaSettings.vision_memory_reason || 'OrcaRouter Vision startup memory gate is not met.'),
          { code: 'INSUFFICIENT_MEMORY', status: 409 });
      // Only call stop scripts for services confirmed running. Calling every
      // WSL stop script can fail when its distro is unavailable, even though
      // that service is already stopped, and would prevent Strata from starting.
      const runningIds = new Set(current.models.filter((model) => model.running).map((model) => model.id));
      const stopScripts = [...new Set(Object.entries(MODELS)
        .filter(([other]) => other !== id && runningIds.has(other))
        .map(([, model]) => model.stop))];
      await Promise.all(stopScripts.map((script) => runScript(require('node:path').join(scriptsDir, script))));
      state.operation = 'starting'; state.selected = id; state.startedAt = new Date().toISOString(); state.lastError = null; save();
      await reportActivity(true);
      try {
        // Only the WSL2 SGLang services use Windows portproxy on 30000/30001.
        // Native Project Maya (8080) must start under its work hold without
        // touching the administrator-only WSL portproxy configuration.
        if (id === 'qwen38' || id === 'qwen3coder')
          await runScript(require('node:path').join(scriptsDir, 'sync-sglang-portproxy.ps1'));
        const scriptArgs = [];
        if (MODELS[id].quantSelector) {
          const quant = getStrataQuant();
          if (!['IQ2_XS', 'IQ3_XXS'].includes(quant.selected)) throw new Error(`Unsupported Strata quantization: ${quant.selected}`);
          if (quant.selected === 'IQ3_XXS' && !quant.prepared) throw new Error('IQ3_XXS is selected but not prepared');
          scriptArgs.push('-Quant', quant.selected);
        }
        if (MODELS[id].orca && !(MODELS[id].orcaVision ? orcaSettings.vision_prepared : orcaSettings.prepared))
          throw new Error(`${MODELS[id].label} is not prepared. Use the OrcaRouter setup button first.`);
        if (id === 'minimaxflash' && !getMayaExtraSettings().minimaxmayaXS?.prepared)
          throw new Error(`${MODELS[id].label} is not prepared. Use the Maya MiniMax setup button first.`);
        if (id === 'inkling2small' && !getMayaExtraSettings().inkling2small?.compatible)
          throw new Error(getMayaExtraSettings().inkling2small?.reason || 'Inkling 2 Small does not fit this PC.');
        if (id === 'glm53flash' || id === 'glm53flashvision') {
          if (!getMayaSettings().variants?.[id]?.prepared)
            throw new Error(`${MODELS[id].label} is not prepared. Use the Project Maya setup button first.`);
          if (MODELS[id].vision) scriptArgs.push('-Vision');
        }
        if (id === 'deepseekflashvision' && !getDeepSeekSettings().prepared)
          throw new Error(`${MODELS[id].label} is not prepared. Complete the Project Maya DeepSeek setup first.`);
        if (id === 'minimaxflash' && !getMayaExtraSettings().minimaxmayaXS?.prepared)
          throw new Error(`${MODELS[id].label} is not prepared. Use the Maya MiniMax setup button first.`);
        if (id === 'inkling2small' && !getMayaExtraSettings().inkling2small?.runtime_supported)
          throw new Error('Inkling 2 Small requires an updated Project Maya release.');
        if (id === 'minimaxflash') scriptArgs.push('-Model', id);
        await runScript(require('node:path').join(scriptsDir, MODELS[id].start), scriptArgs);
      }
      catch (error) { state.operation = 'failed'; state.lastError = error.message; save(); await reportActivity(false); throw error; }
      return status();
    });
  }
  function setWorkHold(minutes) {
    state.holdUntil = minutes > 0 ? new Date(Date.now() + minutes * 60000).toISOString() : null;
    save(); scheduleStop();
    return minutes > 0 ? status() : stopAll({ clearHold: true });
  }
  scheduleStop();
  // Reconcile persisted state with the health endpoints immediately after a
  // monitor restart; do not wait for somebody to open the dashboard.
  status().catch((error) => log('initial SGLang status failed:', error.message));
  return { status, select, stopAll, setWorkHold };
}

module.exports = { createSglangServiceManager };
