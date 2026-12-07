// Presence panel. Renders the NKS response as delivered: nothing here decides presence or sleep ETA.
(() => {
  const $ = (id) => document.getElementById(id);
  const TZ = 'Asia/Tokyo'; // NKS sends UTC; people always see JST
  const hhmm = (iso) => new Date(iso).toLocaleTimeString('ja-JP', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  const dayOf = (iso) => new Date(iso).toLocaleDateString('ja-JP', { timeZone: TZ });
  // HH:MM, with the date prefixed when it is not today (JST)
  const when = (iso) => (dayOf(iso) === dayOf(Date.now()) ? hhmm(iso) : `${new Date(iso).toLocaleDateString('ja-JP', { timeZone: TZ, month: 'numeric', day: 'numeric' })} ${hhmm(iso)}`);
  const full = (iso) => new Date(iso).toLocaleString('ja-JP', { timeZone: TZ, hour12: false });
  const buttons = () => document.querySelectorAll('#presence .pr-actions button');
  const dash = (iso) => iso ? full(iso) : '—';

  function createPowerPanel() {
    const panel = document.createElement('section');
    panel.className = 'power-card';
    panel.setAttribute('aria-live', 'polite');
    panel.innerHTML = '<div><span class="power-label">PC 電源状態</span><strong id="power-state">確認中</strong><small id="power-detail">状態を取得しています</small></div><div class="power-history"><span>監視開始 <time id="power-started">—</time></span><span>最終スリープ <time id="power-suspend">—</time></span><span>最終復帰 <time id="power-resume">—</time></span></div>';
    $('presence').before(panel);
  }

  function renderPower() {
    if (!$('power-state')) createPowerPanel();
    const power = snap && snap.power;
    const operating = Boolean(power && power.operating);
    const response = snap && snap.nks && snap.nks.response;
    const holds = response && Array.isArray(response.sleep_blocked_by) ? response.sleep_blocked_by : [];
    const localBusy = Boolean(snap && snap.local && snap.local.busy);
    const workHeld = holds.includes('work_hold');
    const remoteState = snap && snap.remoteSession && snap.remoteSession.state;
    if (!operating) {
      $('power-state').textContent = '○ 状態を確認できません';
      $('power-state').className = 'power-unknown';
      $('power-detail').textContent = '監視プローブからの応答がありません';
    } else if (remoteState === 'active' || remoteState === 'grace') {
      $('power-state').textContent = remoteState === 'active' ? '● 稼働中・RDP接続中' : '● 稼働中・RDP再接続待ち';
      $('power-state').className = 'power-ok';
      const guard = snap.sleepGuard && snap.sleepGuard.running ? 'ローカルsleep guard有効' : 'ローカルsleep guard起動を確認中';
      const until = remoteState === 'grace' && snap.remoteSession.graceUntil ? `（${when(snap.remoteSession.graceUntil)}まで）` : '';
      const nasBlocks = snap.nks && snap.nks.response && Array.isArray(snap.nks.response.sleep_blocked_by)
        ? snap.nks.response.sleep_blocked_by.includes('remote_session') : false;
      const nas = snap.nks && snap.nks.status === 'ok'
        ? nasBlocks ? 'NASがremote_sessionを抑止理由として確認済み' : `NAS心拍 remote_session=${remoteState}送信中（抑止理由は未確認）`
        : `NAS通信未確認・remote_session=${remoteState}`;
      $('power-detail').textContent = `${guard}${until} ／ ${nas}`;
    } else if (localBusy) {
      $('power-state').textContent = '● 稼働中・Ollama 作業中';
      $('power-state').className = 'power-ok';
      $('power-detail').textContent = `直近 ${snap.local.decayMin} 分以内にローカル推論を確認しました`;
    } else if (workHeld) {
      $('power-state').textContent = '● 稼働中・作業宣言中';
      $('power-state').className = 'power-ok';
      $('power-detail').textContent = snap.sleepGuard && snap.sleepGuard.running
        ? 'NAS に宣言済み・この PC の自動スリープも抑止中'
        : 'NAS に宣言済み・この PC の自動スリープ抑止を開始中';
    } else {
      $('power-state').textContent = '● 待機中（仕事なし・寝てない）';
      $('power-state').className = 'power-idle';
      $('power-detail').textContent = 'PC は稼働中ですが、Ollama の推論・作業宣言は確認されていません';
    }
    $('power-started').textContent = dash(power && power.startedAt);
    $('power-suspend').textContent = dash(power && power.lastSuspendAt);
    $('power-resume').textContent = dash(power && power.lastResumeAt);
  }

  let snap = null;
  let live = null;
  let gpuServices = null;
  let sglangServices = null;
  let mayaSettings = null;
  let mayaExtraSettings = null;
  let strataQuant = null;
  let strataQuantDirty = false;
  let unreachable = false;
  let busy = false;

  const gib = (bytes) => `${(Number(bytes || 0) / 1024 ** 3).toFixed(1)} GB`;

  function createGpuPanel() {
    const panel = document.createElement('section');
    panel.className = 'gpu-card';
    panel.innerHTML = '<div class="gpu-title"><span>ロード中のモデル / GPU メモリ</span><small id="gpu-total">確認中</small></div><div id="gpu-models" class="gpu-models"></div>';
    const usage = document.createElement('div');
    usage.className = 'gpu-vram';
    usage.innerHTML = '<div class="gpu-vram-label"><span id="gpu-vram-label">GPU 全体の VRAM</span><span id="gpu-vram-detail">確認中</span></div><div class="gpu-vram-bar"><b id="gpu-vram-other"></b><b id="gpu-vram-ollama"></b></div>';
    panel.append(usage);
    $('power-state').closest('section').after(panel);
  }

  function renderGpu() {
    if (!$('gpu-models')) createGpuPanel();
    const models = live && Array.isArray(live.loaded) ? live.loaded : [];
    const box = $('gpu-models');
    const totalVram = models.reduce((sum, model) => sum + Number(model.size_vram || 0), 0);
    const gpu = live && Array.isArray(live.gpu) ? live.gpu[0] : null;
    const ollamaMiB = totalVram / 1024 / 1024;
    if (gpu) {
      const ollamaPct = Math.min(gpu.usedPct, Math.round(ollamaMiB / gpu.totalMiB * 100));
      const otherPct = Math.max(0, gpu.usedPct - ollamaPct);
      $('gpu-vram-label').textContent = `${gpu.name} の専用 VRAM`;
      $('gpu-vram-detail').textContent = `${(gpu.usedMiB / 1024).toFixed(1)} / ${(gpu.totalMiB / 1024).toFixed(1)} GB (${gpu.usedPct}%) · GPU ${gpu.utilizationPct}%`;
      $('gpu-vram-other').style.width = `${otherPct}%`;
      $('gpu-vram-ollama').style.width = `${ollamaPct}%`;
      $('gpu-total').textContent = `Ollama ${gib(totalVram)} / その他 約 ${(Math.max(0, gpu.usedMiB - ollamaMiB) / 1024).toFixed(1)} GB`;
    } else {
      $('gpu-vram-label').textContent = 'GPU 全体の VRAM';
      $('gpu-vram-detail').textContent = 'NVIDIA 使用量を取得できません';
      $('gpu-vram-other').style.width = '0%';
      $('gpu-vram-ollama').style.width = '0%';
    }
    $('gpu-total').textContent = models.length ? `モデル使用 VRAM 合計 ${gib(totalVram)}` : 'ロード中のモデルなし';
    if (gpu && models.length) $('gpu-total').textContent = `Ollama ${gib(totalVram)} / その他 約 ${(Math.max(0, gpu.usedMiB - ollamaMiB) / 1024).toFixed(1)} GB`;
    box.replaceChildren();
    if (!models.length) {
      box.textContent = live ? 'ロード中のモデルはありません' : 'モデル情報を取得できません';
      return;
    }
    for (const model of models) {
      const row = document.createElement('div');
      row.className = 'gpu-model';
      const total = Number(model.size || 0);
      const vram = Number(model.size_vram || 0);
      const ratio = total > 0 ? Math.min(100, Math.round(vram / total * 100)) : 0;
      const offload = vram === 0 ? 'CPU' : ratio >= 98 ? 'GPU 全載' : `GPU ${ratio}%`;
      const name = document.createElement('b');
      name.textContent = model.name || model.model || '名称不明';
      const meta = document.createElement('small');
      meta.textContent = `${offload} · VRAM ${gib(vram)} / モデル ${gib(total)}`;
      row.append(name, meta);
      box.append(row);
    }
  }

  function createGpuServicesPanel() {
    const panel = document.createElement('section');
    panel.className = 'agent-services-card';
    panel.innerHTML = '<div class="agent-services-title"><span>ローカル AI 補助サービス</span><small id="agent-services-note">確認中</small></div><div id="agent-services-list" class="agent-services-list"></div>';
    $('gpu-models').closest('section').after(panel);
  }

  function renderGpuServices() {
    if (!$('agent-services-list')) createGpuServicesPanel();
    const list = $('agent-services-list');
    list.replaceChildren();
    if (!gpuServices || !gpuServices.supported) {
      $('agent-services-note').textContent = '状態を取得できません';
      list.textContent = 'Whisper／rerank のタスク情報を取得できません';
      return;
    }
    $('agent-services-note').textContent = gpuServices.pausedByMonitor?.length
      ? `作業宣言中：${when(gpuServices.holdUntil)} まで停止`
      : '通常稼働';
    for (const service of gpuServices.services) {
      const item = document.createElement('div');
      item.className = `agent-service ${service.running && service.health ? 'running' : 'stopped'}`;
      const name = document.createElement('b');
      name.textContent = service.kind === 'whisper' ? 'Whisper' : 'rerank';
      const status = document.createElement('small');
      const task = service.running === null ? 'タスク状態不明' : service.running ? '稼働' : '停止';
      status.textContent = `${task} / health ${service.health ? 'OK' : 'なし'}`;
      item.append(name, status);
      list.append(item);
    }
  }

  function createSglangPanel() {
    const panel = document.createElement('section');
    panel.className = 'agent-services-card';
    panel.innerHTML = '<div class="agent-services-title"><span>大型 LLM モデル起動</span><small id="sglang-note">確認中</small></div><div id="sglang-list" class="agent-services-list"></div>';
    $('agent-services-list').closest('section').after(panel);
  }

  // Setup panels for model families that have no files on this PC go into a collapsed
  // section, so the main view shows only what is installed here.
  function familyPresent(name) {
    const families = sglangServices && sglangServices.installed && sglangServices.installed.families;
    return !families || families[name] !== false;
  }

  function placeSetupPanel(element, present) {
    const section = element.closest('section');
    let more = $('model-setup-more');
    if (!more) {
      more = document.createElement('details');
      more.id = 'model-setup-more'; more.className = 'agent-services-card';
      more.innerHTML = '<summary>このPCに未導入のモデル（準備ボタン）</summary>';
      $('sglang-list').closest('section').after(more);
    }
    // Move only when the place changes: moving a panel every poll would steal focus from its controls.
    if (present && (!section.dataset.placed || section.parentElement === more)) more.before(section);
    else if (!present && section.parentElement !== more) more.append(section);
    section.dataset.placed = '1';
    more.hidden = !more.querySelector('section');
  }

  function createStrataQuantPanel() {
    const panel = document.createElement('section');
    panel.className = 'agent-services-card';
    panel.innerHTML = '<div class="agent-services-title"><span>Strata Qwen3.8 量子化</span><small id="strata-quant-note">状態を確認中</small></div><div class="quant-controls"><label id="strata-quant-choice">起動時の量子化 <select id="strata-quant-select"></select></label><button type="button" id="strata-quant-save">設定を保存</button><button type="button" id="strata-quant-setup">IQ3_XXSを準備</button></div><small id="strata-quant-output"></small>';
    $('sglang-list').closest('section').after(panel);
    $('strata-quant-save').addEventListener('click', saveStrataQuant);
    $('strata-quant-setup').addEventListener('click', prepareStrataIQ3);
    $('strata-quant-select').addEventListener('change', () => { strataQuantDirty = true; });
  }

  function createStrataUncensoredPanel() {
    const panel = document.createElement('section');
    panel.className = 'agent-services-card';
    panel.innerHTML = '<div class="agent-services-title"><span>Qwen3.8-Flash-Next Uncensored / OrcaRouter</span><small id="strata-uncensored-note">状態を確認中</small></div><div class="quant-controls"><button type="button" id="strata-uncensored-setup">IQ2_XXS Vision 128Kを準備（約74.8GB）</button><a href="https://huggingface.co/orcarouter/Qwen3.8-Flash-Next-Uncensored-GGUF" target="_blank" rel="noopener">HFで利用許可を確認</a></div><small id="strata-uncensored-output"></small>';
    $('strata-quant-select').closest('section').after(panel);
    $('strata-uncensored-setup').addEventListener('click', prepareStrataUncensored);
  }

  function createMayaSetupPanel() {
    const panel = document.createElement('section');
    panel.className = 'agent-services-card';
    panel.innerHTML = '<div class="agent-services-title"><span>Project Maya / GLM-5.3-Flash Maya-XS</span><small id="maya-note">状態を確認中</small></div><div class="quant-controls"><button type="button" id="maya-setup">エンジンを準備</button><button type="button" id="maya-vision-setup">Visionを追加準備</button></div><small id="maya-output"></small>';
    $('sglang-list').closest('section').after(panel);
    $('maya-setup').addEventListener('click', prepareMaya);
    $('maya-vision-setup').addEventListener('click', prepareMayaVision);
    const extras = document.createElement('section');
    extras.className = 'agent-services-card';
    extras.innerHTML = '<div class="agent-services-title"><span>Project Maya / MiniMax・Inkling 2 Small</span><small id="maya-extra-note">状態確認中</small></div><div class="quant-controls"><button type="button" id="maya-minimax-setup">MiniMax 準備</button><button type="button" id="maya-inkling-setup">Inkling 2 Small 準備</button></div><small id="maya-extra-output"></small>';
    $('maya-setup').closest('section').after(extras);
    $('maya-minimax-setup').addEventListener('click', () => prepareMayaExtra('minimaxmayaXS'));
    $('maya-inkling-setup').addEventListener('click', () => prepareMayaExtra('inkling2small'));
  }

  async function refreshMaya() {
    try {
      const response = await fetch('/monitor/api/maya', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      mayaSettings = await response.json();
      if (!$('maya-setup')) createMayaSetupPanel();
      placeSetupPanel($('maya-setup'), familyPresent('maya'));
      const setup = mayaSettings.setup || {};
      const visionSetup = mayaSettings.vision_setup || {};
      const textPrepared = mayaSettings.variants?.glm53flash?.prepared ?? mayaSettings.prepared;
      const visionPrepared = mayaSettings.variants?.glm53flashvision?.prepared ?? false;
      const partial = Number(mayaSettings.downloaded_bytes || 0);
      const expected = Number(mayaSettings.expected_bytes || 73400000000);
      $('maya-note').textContent = setup.state === 'running' ? '初回セットアップ中' : setup.state === 'failed'
        ? `セットアップ失敗: ${setup.error}` : visionSetup.state === 'running' ? 'Vision追加準備中（CUDAエンジン構築・約1.14GB取得）' : visionSetup.state === 'failed' ? `Vision準備失敗: ${visionSetup.error}` : visionPrepared ? 'Vision / テキスト両モード準備完了・128K' : textPrepared ? 'テキスト準備完了・Vision追加準備が可能・128K' : mayaSettings.model_downloaded
          ? '重み取得済み・エンジン未構築' : partial > 0 ? `モデル取得中 ${(partial / 1e9).toFixed(1)} / ${(expected / 1e9).toFixed(1)} GB`
            : 'モデル未取得';
      $('maya-setup').textContent = mayaSettings.prepared ? '準備完了' : setup.state === 'running' ? '準備中' : 'エンジンを準備';
      $('maya-setup').disabled = busy || setup.state === 'running' || mayaSettings.prepared || !mayaSettings.model_downloaded;
      $('maya-vision-setup').textContent = visionPrepared ? 'Vision準備完了' : visionSetup.state === 'running' ? 'Vision準備中' : 'Visionを追加準備';
      $('maya-vision-setup').disabled = busy || !textPrepared || visionPrepared || visionSetup.state === 'running' || setup.state === 'running';
      $('maya-output').textContent = (visionSetup.output || setup.output) ? (visionSetup.output || setup.output).split('\n').filter(Boolean).slice(-2).join(' / ') : 'Vision追加準備はCUDAエンジンを構築し、約1.14GBを取得します。GPUが空いているときに実行します。';
    } catch { /* monitor may be restarting */ }
  }

  async function prepareMayaVision() {
    $('maya-vision-setup').disabled = true;
    try {
      const response = await fetch('/monitor/api/maya/vision-setup', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      mayaSettings = data;
      $('pr-message').className = 'pr-message'; $('pr-message').textContent = 'Project MayaのVision追加準備を開始しました';
      await refreshMaya();
    } catch (error) { $('maya-vision-setup').disabled = false; $('pr-message').className = 'pr-message err'; $('pr-message').textContent = error.message; }
  }

  async function prepareMaya() {
    $('maya-setup').disabled = true;
    try {
      const response = await fetch('/monitor/api/maya/setup', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      mayaSettings = data;
      $('pr-message').className = 'pr-message'; $('pr-message').textContent = 'Project Mayaの初回セットアップを開始しました';
      await refreshMaya();
    } catch (error) {
      $('maya-setup').disabled = false;
      $('pr-message').className = 'pr-message err'; $('pr-message').textContent = error.message;
    }
  }

  async function refreshMayaExtra() {
    try {
      const response = await fetch('/monitor/api/maya/extra', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      mayaExtraSettings = await response.json();
      if (!$('maya-minimax-setup')) return;
      placeSetupPanel($('maya-minimax-setup'), familyPresent('mayaExtra'));
      const mini = mayaExtraSettings.minimaxmayaXS || {};
      const ink = mayaExtraSettings.inkling2small || {};
      const miniState = mini.setup || {};
      const inkState = ink.setup || {};
      $('maya-minimax-setup').textContent = mini.prepared ? 'MiniMax 準備完了' : miniState.state === 'running' ? 'MiniMax 準備中' : 'MiniMax 準備';
      $('maya-minimax-setup').disabled = busy || miniState.state === 'running' || mini.prepared || !mini.model_downloaded;
      $('maya-inkling-setup').textContent = ink.prepared ? 'Inkling 準備完了' : inkState.state === 'running' ? 'Inkling 準備中' : 'Inkling 2 Small 準備';
      $('maya-inkling-setup').disabled = busy || inkState.state === 'running' || ink.prepared || !ink.model_downloaded || !ink.runtime_supported || ink.compatible === false;
      $('maya-extra-note').textContent = mini.prepared ? 'MiniMax 準備済み' : mini.model_downloaded ? 'MiniMax 重み取得済み・実行準備が必要' : 'MiniMax 重み取得中または未取得';
      $('maya-extra-output').textContent = !ink.runtime_supported
        ? 'Inkling 2 Small は Maya 1.1.86 以降が必要です。現在の Maya を更新してから準備できます。'
        : ink.compatible === false ? (ink.reason || 'このPCではInkling 2 Smallを準備できません。')
        : ink.prepared ? 'Inkling 2 Small 準備済み'
          : ink.model_downloaded ? 'Inkling の重み取得済み・実行準備が必要'
            : 'このPCのRAM+VRAMは約94GBです。MiniMax XSは約100GB、Inkling Smallは約130GB以上必要なため、準備後も起動できない可能性があります。';
    } catch { /* monitor may be restarting */ }
  }

  async function prepareMayaExtra(model) {
    const button = model === 'minimaxmayaXS' ? $('maya-minimax-setup') : $('maya-inkling-setup');
    button.disabled = true;
    try {
      const response = await fetch('/monitor/api/maya/extra/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      $('pr-message').className = 'pr-message'; $('pr-message').textContent = 'Project Maya モデルの準備を開始しました';
      await refreshMayaExtra();
    } catch (error) {
      button.disabled = false; $('pr-message').className = 'pr-message err'; $('pr-message').textContent = error.message;
    }
  }

  async function refreshStrataQuant() {
    try {
      const response = await fetch('/monitor/api/strata-quant', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      strataQuant = await response.json();
      if (!$('strata-quant-select')) createStrataQuantPanel();
      placeSetupPanel($('strata-quant-select'), familyPresent('strata'));
      // Offer only the quantizations installed here; with one or none there is nothing to choose.
      const choices = strataQuant.choices || [];
      const select = $('strata-quant-select');
      if (select.dataset.choices !== choices.join()) {
        const labels = { IQ2_XS: 'IQ2_XS（現行）', IQ3_XXS: 'IQ3_XXS（3-bit級）' };
        select.replaceChildren(...choices.map((quant) => Object.assign(document.createElement('option'), { value: quant, textContent: labels[quant] || quant })));
        select.dataset.choices = choices.join();
      }
      $('strata-quant-choice').hidden = choices.length <= 1;
      $('strata-quant-save').hidden = choices.length <= 1;
      if (!strataQuantDirty && document.activeElement !== $('strata-quant-select'))
        $('strata-quant-select').value = strataQuant.selected;
      const setup = strataQuant.setup || {};
      $('strata-quant-note').textContent = setup.state === 'running' ? 'IQ3_XXSを準備中（約76GB）' : setup.state === 'failed' ? `準備失敗: ${setup.error}` : setup.state === 'complete' || strataQuant.prepared ? 'IQ3_XXS準備完了' : 'IQ3_XXS未準備';
      $('strata-quant-setup').disabled = setup.state === 'running' || strataQuant.prepared;
      $('strata-quant-output').textContent = setup.output ? setup.output.split('\n').filter(Boolean).slice(-2).join(' / ') : '外部APIのモデルIDは従来どおり。量子化は次回のセッション起動から反映されます。';
    } catch { /* monitor may be restarting */ }
  }

  async function refreshStrataUncensored() {
    try {
      const response = await fetch('/monitor/api/strata-uncensored-iq2xxs', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const settings = await response.json();
      if (!$('strata-uncensored-setup')) createStrataUncensoredPanel();
      placeSetupPanel($('strata-uncensored-setup'), familyPresent('orca'));
      const setup = settings.setup || {};
      const downloaded = Number(settings.downloaded_bytes || 0);
      const expected = Number(settings.expected_bytes || 85202668032);
      $('strata-uncensored-note').textContent = setup.state === 'running' ? '重み取得・Strata pack変換中'
        : setup.state === 'failed' ? `準備失敗: ${setup.error}`
          : settings.prepared ? `準備完了・IQ2_XXS / Vision 128K${settings.vision_memory_gate_passed ? '' : ` / 起動保留: 空きRAM ${settings.free_ram_gib}/${settings.min_free_ram_gib} GiB`}`
            : downloaded > 0 ? `モデル取得済み ${(downloaded / 1e9).toFixed(1)} / ${(expected / 1e9).toFixed(1)} GB`
              : '未準備・HFの利用許可が必要';
      $('strata-uncensored-setup').textContent = settings.prepared ? '準備完了' : setup.state === 'running' ? '準備中' : 'IQ2_XXS Vision 128Kを準備（約74.8GB）';
      $('strata-uncensored-setup').disabled = busy || setup.state === 'running' || settings.prepared;
      $('strata-uncensored-output').textContent = setup.output ? setup.output.split('\n').filter(Boolean).slice(-2).join(' / ')
        : '外部APIのモデルID: strata128kuncensoredvision。IQ2_XXS / 128K / Vision。IQ3_XXSテキスト版のID strata128kuncensored はそのままです。';
    } catch { /* monitor may be restarting */ }
  }

  async function prepareStrataUncensored() {
    $('strata-uncensored-setup').disabled = true;
    try {
      const response = await fetch('/monitor/api/strata-uncensored-iq2xxs/setup', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      $('pr-message').className = 'pr-message'; $('pr-message').textContent = 'OrcaRouter Uncensored IQ2_XXS Vision 128K の準備を開始しました';
      await refreshStrataUncensored();
    } catch (error) {
      $('strata-uncensored-setup').disabled = false;
      $('pr-message').className = 'pr-message err'; $('pr-message').textContent = error.message;
    }
  }

  async function saveStrataQuant() {
    const quant = $('strata-quant-select').value;
    try {
      const response = await fetch('/monitor/api/strata-quant', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quant }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      strataQuant = data;
      strataQuantDirty = false;
      $('strata-quant-select').value = data.selected;
      $('pr-message').className = 'pr-message'; $('pr-message').textContent = `${quant} を次回のStrata起動に設定しました`;
      await refreshStrataQuant();
    } catch (error) { $('pr-message').className = 'pr-message err'; $('pr-message').textContent = error.message; }
  }

  async function prepareStrataIQ3() {
    $('strata-quant-setup').disabled = true;
    try {
      const response = await fetch('/monitor/api/strata-quant/setup', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      $('pr-message').className = 'pr-message'; $('pr-message').textContent = 'IQ3_XXSの準備を開始しました';
      await refreshStrataQuant();
    } catch (error) { $('strata-quant-setup').disabled = false; $('pr-message').className = 'pr-message err'; $('pr-message').textContent = error.message; }
  }

  function createSglangStartModal() {
    const modal = document.createElement('div');
    modal.id = 'sglang-start-modal'; modal.className = 'sglang-modal'; modal.hidden = true;
    modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = '<div class="sglang-modal-card"><span class="sglang-spinner" aria-hidden="true"></span><h2>大型 LLM モデルを起動しています</h2><p id="sglang-modal-detail">準備中です。完了まで操作しないでください。</p><ol id="sglang-modal-flow" class="sglang-modal-flow"></ol><small>モデルの読み込みには数分かかることがあります。この画面は自動で閉じます。</small></div>';
    document.body.append(modal);
  }

  function renderSglangStartModal() {
    if (!$('sglang-start-modal')) createSglangStartModal();
    const modal = $('sglang-start-modal');
    const starting = sglangServices && sglangServices.operation === 'starting';
    modal.hidden = !starting;
    if (!starting) return;
    const elapsed = Math.max(0, Math.floor((Date.now() - Date.parse(sglangServices.startedAt || Date.now())) / 1000));
    $('sglang-modal-detail').textContent = `${sglangServices.selected || '大型 LLM'} を起動中（${elapsed} 秒）。完了まで操作しないでください。`;
    const steps = sglangServices.selected === 'onejev9b' ? ['GPU 解放を確認', 'WSL2 / Flide プロセスを開始', 'モデル重みをロード（fp8）', '判定の応答を確認'] : sglangServices.selected === 'deepseekflashvision' ? ['GPU 解放を確認', 'Project Maya DS4エンジンを開始', 'Maya-XS重みをロード', 'Vision / 64K APIの起動を確認'] : sglangServices.selected?.startsWith('glm53flash') ? ['GPU 解放を確認', 'Project Maya エンジンを開始', 'Maya-XS 重みをロード', '128K API の起動を確認'] : sglangServices.selected === 'strata128kuncensored' ? ['GPU 解放を確認', 'Strata OrcaRouterエンジンを開始', '32K IQ3_XXSをロード', 'API の起動を確認'] : sglangServices.selected?.startsWith('strata128k') ? ['GPU 解放を確認', 'Strata プロセスを開始', '128K 設定を確認', 'モデル重みをロード', 'API の起動を確認'] : ['GPU 解放を確認', 'WSL2 / SGLang プロセスを開始', 'モデル重みをロード', 'NVFP4 カーネルを準備', 'API の起動を確認'];
    const active = elapsed < 8 ? 1 : elapsed < 45 ? 2 : elapsed < 180 ? 3 : 4;
    $('sglang-modal-flow').replaceChildren(...steps.map((label, index) => {
      const item = document.createElement('li'); item.className = index < active ? 'done' : index === active ? 'active' : ''; item.textContent = label; return item;
    }));
  }

  function workHoldActive() {
    return Boolean(sglangServices && sglangServices.holdUntil && Date.parse(sglangServices.holdUntil) > Date.now());
  }

  function renderSglangServices() {
    if (!$('sglang-list')) createSglangPanel();
    const list = $('sglang-list'); list.replaceChildren();
    const declared = workHoldActive();
    const starting = sglangServices && sglangServices.operation === 'starting';
    const enabled = declared && sglangServices.gpuReleased;
    const sleepGuard = sglangServices && sglangServices.sleepBlocked ? ' / 自動スリープ抑止中' : '';
    $('sglang-note').textContent = !declared ? `作業宣言中のみ操作可能${sleepGuard}` : enabled ? `作業宣言中：${when(sglangServices.holdUntil)} まで操作可能${sleepGuard}` : `${sglangServices.gpuReleaseDetail || 'GPU 解放を確認中です'}${sleepGuard}`;
    for (const model of (sglangServices && sglangServices.models) || []) {
      const item = document.createElement('div');
      item.className = `agent-service ${model.running ? 'running' : 'stopped'}`;
      const name = document.createElement('b'); name.textContent = model.label;
      // Only models installed on this PC are listed; one still being prepared cannot be started yet.
      const needsPrepare = model.prepared === false;
      const status = document.createElement('small'); status.textContent = `${model.running ? '起動中' : '停止中'}${needsPrepare ? ' / 初回準備が必要' : ''}${model.reason ? ` / ${model.reason}` : ''} / :${model.port}`;
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'sglang-toggle'; button.textContent = model.running ? '停止' : '起動';
      button.disabled = busy || starting || !enabled || (needsPrepare && !model.running) || (model.compatible === false && !model.running);
      button.addEventListener('click', () => setSglangModel(model.running ? null : model.id));
      item.append(name, status, button); list.append(item);
    }
  }

  async function setSglangModel(model) {
    busy = true; render(); renderSglangServices(); renderSglangStartModal();
    try {
      const response = await fetch('/monitor/api/sglang-services', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      sglangServices = data;
      $('pr-message').className = 'pr-message';
      $('pr-message').textContent = model ? '大型 LLM モデルの起動を開始しました' : '大型 LLM モデルを停止しました';
    } catch (error) { $('pr-message').className = 'pr-message err'; $('pr-message').textContent = `失敗: ${error.message}`; }
    finally { busy = false; render(); renderSglangServices(); renderSglangStartModal(); }
  }

  function setStatus(text, kind, detail) {
    $('pr-status').textContent = text;
    $('pr-status').className = `pr-status ${kind}`;
    $('pr-detail').textContent = detail || '';
  }

  function chips(names) {
    const box = $('pr-holds');
    box.replaceChildren(...names.map((name) => Object.assign(document.createElement('span'), { textContent: name })));
  }

  function render() {
    renderPower();
    const setButtons = () => buttons().forEach((b) => { b.disabled = busy || !snap || !snap.configured; });
    setButtons();
    if (unreachable || !snap) {
      setStatus('不明', 'unknown', 'ダッシュボードのサーバーと通信できません');
      chips(['不明']);
      return;
    }
    $('pr-host').textContent = snap.configured ? `host ${snap.hostId}` : '';
    const { nks } = snap;
    const r = nks.response;
    $('pr-lastok').textContent = (nks.lastOkAt ? full(nks.lastOkAt) : '—') + (nks.status === 'failing' && nks.consecutiveFailures ? `（${nks.consecutiveFailures} 回連続で失敗）` : '');
    const { probe } = snap;
    const remote = snap.remoteSession || { state: 'unknown' };
    const remoteLabel = ({ active: 'RDP接続中', grace: `RDP切断猶予${remote.graceUntil ? ` 〜${when(remote.graceUntil)}` : ''}`, none: 'RDPなし', unknown: '判定不能' })[remote.state] || '判定不能';
    $('pr-measure').textContent = probe.alive
      ? `無操作 ${probe.idleSec} 秒 ／ ロック: ${probe.locked ? 'あり' : 'なし'} ／ ${remoteLabel} ／ 待機設定: ${snap.standbyTimeoutMin === null ? '不明' : snap.standbyTimeoutMin === 0 ? '無効' : `${snap.standbyTimeoutMin} 分`}`
      : `無操作: 測定できていません ／ ${remoteLabel}`;

    if (nks.status === 'unconfigured') { setStatus('不明', 'unknown', 'NKS が未設定です（環境変数 NKS_URL / NKS_API_KEY / NKS_HOST_ID）'); chips(['不明']); return; }
    if (nks.status === 'failing') { setStatus('不明', 'unknown', `NAS と通信できていません（寝かされる可能性があります）${nks.lastError ? `\n${nks.lastError}` : ''}`); chips(['不明']); return; }
    if (nks.status !== 'ok' || !r) { setStatus('不明', 'unknown', 'NAS の応答を待っています'); chips(['不明']); return; }

    const blockedBy = r.sleep_blocked_by || [];
    if (r.sleep_eta_at) {
      // Remaining time = (eta - server_time) minus the time since we received the response.
      const remaining = Date.parse(r.sleep_eta_at) - Date.parse(r.server_time) - (Date.now() - nks.receivedAt);
      const text = remaining <= 0 ? 'まもなく寝ます' : remaining < 60000 ? 'あと 1 分未満で寝ます' : `あと ${Math.ceil(remaining / 60000)} 分で寝ます`;
      setStatus(text, 'sleeping-soon', `${when(r.sleep_eta_at)} に寝る見込み${r.sleep_eta_reason ? ` — ${r.sleep_eta_reason}` : ''}`);
    } else {
      setStatus(r.sleep_eta_reason || '寝かせない状態です', blockedBy.length ? 'blocked' : 'unknown', `しきい値 ${r.threshold_min} 分（${r.threshold_source === 'pc' ? 'この PC の申告' : '退避値'}）`);
    }

    const label = {
      presence: () => '在席',
      work_hold: () => `作業宣言（${r.work_hold_until ? `〜${when(r.work_hold_until)}` : ''}${r.work_hold_reason ? `・${r.work_hold_reason}` : ''}）`,
      local_busy: () => `ローカル占有（${snap.local.model || 'モデル不明'}${r.local_busy_until ? `・〜${when(r.local_busy_until)}` : ''}）`
    };
    const names = blockedBy.map((name) => (label[name] ? label[name]() : name));
    if (!names.length) names.push('押さえなし');
    names.push(r.routing === 'blocked' ? '外からの仕事: 受付停止' : '外からの仕事: 受付中');
    chips(names);
  }

  async function poll() {
    try {
      const response = await fetch('/monitor/api/presence', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      snap = await response.json();
      unreachable = false;
    } catch { unreachable = true; }
    try {
      const response = await fetch('/monitor/api/live', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      live = await response.json();
    } catch { live = null; }
    try {
      const response = await fetch('/monitor/api/gpu-services', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      gpuServices = await response.json();
    } catch { gpuServices = null; }
    try {
      const response = await fetch('/monitor/api/sglang-services', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      sglangServices = await response.json();
    } catch { sglangServices = null; }
    render();
    renderGpu();
    renderGpuServices();
    renderSglangServices();
    await refreshMaya();
    await refreshMayaExtra();
    await refreshStrataQuant();
    await refreshStrataUncensored();
    renderSglangStartModal();
  }

  async function declare(minutes) {
    const message = $('pr-message');
    busy = true;
    render();
    message.className = 'pr-message';
    message.textContent = '送信中…';
    try {
      const body = { minutes };
      const reason = $('pr-reason').value.trim();
      if (minutes > 0 && reason) body.reason = reason;
      const response = await fetch('/monitor/api/work-hold', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) { if (data.snapshot) snap = data.snapshot; throw new Error(data.error || `HTTP ${response.status}`); }
      snap = data;
      message.textContent = minutes ? '作業宣言を反映しました' : '作業宣言を解除しました';
    } catch (error) {
      message.className = 'pr-message err';
      message.textContent = `失敗: ${error.message}`;
    } finally { busy = false; render(); }
  }

  buttons().forEach((button) => button.addEventListener('click', () => declare(Number(button.dataset.minutes))));
  poll();
  setInterval(poll, 2000);
  setInterval(render, 1000); // keeps the countdown moving between fetches
})();
