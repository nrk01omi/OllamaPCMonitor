const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const readline = require('node:readline');
const { createPresence } = require('./presence');
const { getGpuStatus } = require('./gpu');
const { createGpuServiceManager } = require('./gpu-services');
const { createSglangServiceManager } = require('./sglang-services');
const { createSleepGuard } = require('./sleep-guard');
const { createModelSessions } = require('./model-sessions');
const { createInferenceGateway } = require('./inference-gateway');
const { createOllamaGpuCheck } = require('./ollama-gpu-check');
const { spawn, execFileSync } = require('node:child_process');
const util = require('node:util');

// Timestamp every emitted line because the scheduled task appends console output
// directly to data/monitor.log.
for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
  const original = console[method].bind(console);
  console[method] = (...args) => {
    for (const line of util.format(...args).split(/\r?\n/))
      original(`[${new Date().toISOString()}] ${line}`);
  };
}

const root = __dirname;

// Optional .env next to server.js (git-ignored). Real environment variables win. Tolerates "KEY = value" and quotes.
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && !line.trimStart().startsWith('#') && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch { /* no .env */ }

const dataDir = path.join(root, 'data');
const eventFile = path.join(dataDir, 'requests.jsonl');
const powerEventFile = path.join(dataDir, 'power-events.jsonl');
const idleEventFile = path.join(dataDir, 'idle-events.jsonl');
const publicDir = path.join(root, 'public');
const upstream = new URL(process.env.OLLAMA_URL || 'http://127.0.0.1:11434');
const checkOllamaGpu = createOllamaGpuCheck([upstream.href, process.env.LOCAL_OLLAMA_URL || 'http://127.0.0.1:11500']);
// 11500 is taken by the dedicated Ollama that the local MCP server (ollama-mcp) starts, so the dashboard uses 11501.
const monitorPort = Number(process.env.MONITOR_PORT || 11501);
const proxyPort = Number(process.env.PROXY_PORT || 11435);
const proxyHost = process.env.PROXY_HOST || '0.0.0.0';
const controlHost = process.env.CONTROL_HOST || '0.0.0.0';
const controlPort = Number(process.env.CONTROL_PORT || 11502);
const logDir = process.env.OLLAMA_LOG_DIR || 'C:\\ollama\\logs';
// Source address of the proxy's own upstream calls. The main Ollama log then shows 127.0.0.2 for forwarded
// requests (possibly from the NAS), which presence.js does not treat as local use.
const upstreamIsLoopback = upstream.hostname === '127.0.0.1';

const sleepGuard = createSleepGuard({
  script: path.join(root, 'scripts', 'sleep-guard.ps1'),
  log: (...args) => console.log('[sleep-guard]', ...args)
});
// Keep an unexpired declaration across monitor restarts, including while NKS
// is temporarily unreachable. The next NKS response reconciles this state.
try {
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'sglang-services-state.json'), 'utf8'));
  sleepGuard.setWorkHoldUntil(saved.holdUntil);
} catch { /* no saved declaration */ }
const presence = createPresence({
  env: process.env,
  version: require('./package.json').version,
  localOllamaUrl: process.env.LOCAL_OLLAMA_URL || 'http://127.0.0.1:11500',
  ollamaLogFile: path.join(logDir, 'ollama.out.log'),
  probeScript: path.join(root, 'probe.ps1'),
  onPowerEvent: appendPowerEvent,
  onIdleEvent: appendIdleEvent,
  onWorkHoldChange: (until) => sleepGuard.setWorkHoldUntil(until),
  onRemoteSessionChange: (state) => sleepGuard.setRemoteSessionActive(state === 'active' || state === 'grace'),
  log: (...args) => console.log('[presence]', ...args)
});

const gpuServices = createGpuServiceManager({
  hostId: process.env.NKS_HOST_ID || '',
  stateFile: path.join(dataDir, 'gpu-services-state.json'),
  pauseFile: path.join(process.env.ProgramData || 'C:\\ProgramData', 'gpu-host-guard', 'intentional-pause.json'),
  log: (...args) => console.log('[gpu-services]', ...args)
});
let modelSessions;
const sglangServices = createSglangServiceManager({
  scriptsDir: path.join(root, 'scripts'),
  stateFile: path.join(dataDir, 'sglang-services-state.json'),
  checkOllamaGpu,
  getStrataQuant: () => modelSessions ? modelSessions.quantSettings() : { selected: 'IQ2_XS', prepared: false },
  getOrcaSettings: () => modelSessions ? modelSessions.orcaSettings() : { prepared: false },
  getOrcaIQ2Settings: () => modelSessions ? modelSessions.orcaIQ2Settings() : { prepared: false },
  getMayaSettings: () => modelSessions ? modelSessions.mayaSettings() : { prepared: false },
  getDeepSeekSettings: () => modelSessions ? modelSessions.deepSeekSettings() : { prepared: false },
  getMayaExtraSettings: () => modelSessions ? modelSessions.mayaExtraSettings() : {},
  getInstallation: () => modelSessions ? modelSessions.installation() : null,
  log: (...args) => console.log('[sglang-services]', ...args),
  onActivityChange: (active) => sleepGuard.setActive(active)
});
// Which models show is decided by what is installed (model-sessions installation()).
// This flag only turns on the 3090's NAS-facing gateway and on-demand Q2_0 start.
const only3090Q2 = process.env.NKS_HOST_ID === '3090' && fs.existsSync('C:/Users/omik/AppData/Local/Strata/launch/q2_0-32k.json');
modelSessions = createModelSessions({
  stateFile: path.join(dataDir, 'model-sessions-state.json'), scriptsDir: path.join(root, 'scripts'),
  checkOllamaGpu,
  gpuServices, sglangServices, presence, sleepGuard,
  policyReady: () => true,
  startQuantSetupRunner: (onLine) => new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'Prepare-Strata-IQ3XXS.ps1')], { windowsHide: true });
    child.stdout.on('data', (chunk) => onLine(String(chunk).trimEnd()));
    child.stderr.on('data', (chunk) => onLine(String(chunk).trimEnd()));
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`IQ3_XXS setup exited with code ${code}`)));
  }),
  startOrcaSetupRunner: (onLine) => new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'Prepare-Strata-Uncensored.ps1')], { windowsHide: true });
    child.stdout.on('data', (chunk) => onLine(String(chunk).trimEnd()));
    child.stderr.on('data', (chunk) => onLine(String(chunk).trimEnd()));
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`OrcaRouter Uncensored setup exited with code ${code}`)));
  }),
  startOrcaIQ2SetupRunner: (onLine) => new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'Prepare-Strata-Uncensored-IQ2XXS.ps1')], { windowsHide: true });
    child.stdout.on('data', (chunk) => onLine(String(chunk).trimEnd()));
    child.stderr.on('data', (chunk) => onLine(String(chunk).trimEnd()));
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`OrcaRouter IQ2_XXS setup exited with code ${code}`)));
  }),
  startMayaSetupRunner: (onLine) => new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'Prepare-Maya.ps1')], { windowsHide: true });
    child.stdout.on('data', (chunk) => onLine(String(chunk).trimEnd()));
    child.stderr.on('data', (chunk) => onLine(String(chunk).trimEnd()));
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`Project Maya setup exited with code ${code}`)));
  }),
  startMayaVisionSetupRunner: (onLine) => new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'Prepare-Maya-Vision.ps1')], { windowsHide: true });
    child.stdout.on('data', (chunk) => onLine(String(chunk).trimEnd()));
    child.stderr.on('data', (chunk) => onLine(String(chunk).trimEnd()));
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`Project Maya Vision setup exited with code ${code}`)));
  }),
  startMayaExtraSetupRunner: (model, onLine) => new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'Prepare-Maya-Extra.ps1'), '-Model', model], { windowsHide: true });
    child.stdout.on('data', (chunk) => onLine(String(chunk).trimEnd()));
    child.stderr.on('data', (chunk) => onLine(String(chunk).trimEnd()));
    child.once('error', reject);
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`Project Maya model setup exited with code ${code}`)));
  }),
  log: (...args) => console.log('[model-sessions]', ...args)
});
async function prepareQ2() {
  const snapshot = presence.getSnapshot();
  if (snapshot.local.busy || (snapshot.nks.response?.work_hold_until && Date.parse(snapshot.nks.response.work_hold_until) > Date.now()))
    return; // Model-session preflight reports the precise conflict.
  const base = upstream.origin;
  const loaded = await (await fetch(`${base}/api/ps`, { signal: AbortSignal.timeout(3000) })).json();
  if (!Array.isArray(loaded.models) || loaded.models.some((model) => !/^bge-m3(?::latest)?$/.test(model.name || model.model || '')))
    return; // Preserve every other model; preflight will reject an occupied GPU.
  for (const model of loaded.models) {
    const response = await fetch(`${base}/api/generate`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: model.name || model.model, keep_alive: 0 }), signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`Could not unload ${model.name || model.model}: HTTP ${response.status}`);
  }
}
const inferenceGateway = createInferenceGateway({ modelSessions, sglangServices, controlPort, q2Mode: only3090Q2,
  prepareQ2: only3090Q2 ? prepareQ2 : undefined });

let events = [];
let powerEvents = [];
let idleEvents = [];
let imported = 0;
let importError = '';

function operationFor(url) {
  const pathname = url.split('?')[0];
  if (pathname.includes('/chat')) return 'chat';
  if (pathname.includes('/generate')) return 'generate';
  if (pathname.includes('/embed') || pathname.includes('/embeddings')) return 'embedding';
  if (pathname.includes('/show')) return 'model-info';
  if (pathname.includes('/ps')) return 'loaded-models';
  if (pathname.includes('/tags')) return 'model-list';
  if (pathname.includes('/pull')) return 'pull';
  if (pathname.includes('/create')) return 'create';
  return pathname.replace(/^\//, '') || 'root';
}

function appendEvent(event) {
  events.push(event);
  // Keep memory bounded. The JSONL file remains the durable source.
  if (events.length > 250000) events.splice(0, events.length - 250000);
  fs.appendFile(eventFile, JSON.stringify(event) + '\n', () => {});
}

function appendPowerEvent(event) {
  const record = { type: event.type, timestamp: event.timestamp || new Date().toISOString() };
  powerEvents.push(record);
  if (powerEvents.length > 100000) powerEvents.splice(0, powerEvents.length - 100000);
  fs.appendFile(powerEventFile, JSON.stringify(record) + '\n', () => {});
}

function appendIdleEvent(event) {
  const record = {
    type: event.type,
    timestamp: event.timestamp || new Date().toISOString(),
    previous_idle_sec: Number(event.previous_idle_sec),
    idle_sec: Number(event.idle_sec),
    session_locked: Boolean(event.session_locked),
    foreground_process: typeof event.foreground_process === 'string' ? event.foreground_process : null,
    injected_input: event.injected_input === 'keyboard' || event.injected_input === 'mouse' ? event.injected_input : null,
    injected_input_at: typeof event.injected_input_at === 'string' ? event.injected_input_at : null
  };
  idleEvents.push(record);
  if (idleEvents.length > 100000) idleEvents.splice(0, idleEvents.length - 100000);
  fs.appendFile(idleEventFile, JSON.stringify(record) + '\n', () => {});
}

async function loadSavedEvents() {
  try {
    const stream = fs.createReadStream(eventFile, { encoding: 'utf8' });
    for await (const line of readline.createInterface({ input: stream, crlfDelay: Infinity })) {
      try { events.push(JSON.parse(line)); } catch { /* ignore incomplete final line */ }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not read monitor data:', error.message);
  }
}

async function loadSavedPowerEvents() {
  try {
    const stream = fs.createReadStream(powerEventFile, { encoding: 'utf8' });
    for await (const line of readline.createInterface({ input: stream, crlfDelay: Infinity })) {
      try {
        const event = JSON.parse(line);
        if (event && typeof event.type === 'string' && Number.isFinite(Date.parse(event.timestamp))) powerEvents.push(event);
      } catch { /* ignore incomplete final line */ }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not read power history:', error.message);
  }
}

async function loadSavedIdleEvents() {
  try {
    const stream = fs.createReadStream(idleEventFile, { encoding: 'utf8' });
    for await (const line of readline.createInterface({ input: stream, crlfDelay: Infinity })) {
      try {
        const event = JSON.parse(line);
        if (event && event.type === 'idle-reset' && Number.isFinite(Date.parse(event.timestamp))) idleEvents.push(event);
      } catch { /* ignore incomplete final line */ }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not read idle history:', error.message);
  }
}

function parseGinLine(line, source) {
  // [GIN] 2026/09/18 - 00:12:46 | 200 | 10.0977ms | 192.168.0.198 | POST "/api/show"
  const match = line.match(/^\[GIN\]\s+(\d{4}\/\d\d\/\d\d)\s+-\s+(\d\d:\d\d:\d\d)\s+\|\s+(\d+)\s+\|\s+([^|]+)\|\s+([^|]+)\|\s+(\w+)\s+"([^"]+)"/);
  if (!match) return null;
  const [, date, time, status, duration, client, method, requestPath] = match;
  const dateIso = date.replaceAll('/', '-') + 'T' + time;
  let durationMs = 0;
  const d = duration.trim();
  if (d.endsWith('ms')) durationMs = Number.parseFloat(d);
  else if (d.endsWith('s')) durationMs = Number.parseFloat(d) * 1000;
  return { timestamp: new Date(dateIso).toISOString(), model: '不明（既存ログ）', operation: operationFor(requestPath), method, path: requestPath, status: Number(status), durationMs, client: client.trim(), source };
}

async function importOllamaLogs() {
  try {
    const files = await fsp.readdir(logDir, { withFileTypes: true });
    const cutoff = Date.now() - 35 * 24 * 60 * 60 * 1000;
    const candidates = [];
    for (const file of files) {
      if (!file.isFile() || !/^ollama\.out(?:-.*)?\.log$/i.test(file.name)) continue;
      const fullPath = path.join(logDir, file.name);
      const stat = await fsp.stat(fullPath);
      if (stat.mtimeMs >= cutoff) candidates.push(fullPath);
    }
    for (const fullPath of candidates) {
      const stream = fs.createReadStream(fullPath, { encoding: 'utf8' });
      for await (const line of readline.createInterface({ input: stream, crlfDelay: Infinity })) {
        const event = parseGinLine(line, 'ollama-log');
        if (event) { events.push(event); imported++; }
      }
    }
  } catch (error) {
    importError = error.message;
  }
}

function asJson(res, value, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

function selectedEvents(rangeHours) {
  const cutoff = Date.now() - rangeHours * 3600_000;
  return events.filter((event) => Date.parse(event.timestamp) >= cutoff);
}

function aggregate(rangeHours, includeNonWork = false) {
  const nonWorkOperations = new Set(['loaded-models', 'model-list']);
  const relevant = selectedEvents(rangeHours).filter((event) => includeNonWork || !nonWorkOperations.has(event.operation));
  // The short-range view is for checking idle-but-awake periods, so retain
  // five-minute detail. Longer views are coarser to remain readable.
  const bucketMs = rangeHours <= 24 ? 5 * 60_000 : rangeHours <= 168 ? 30 * 60_000 : 6 * 3600_000;
  const start = Math.floor((Date.now() - rangeHours * 3600_000) / bucketMs) * bucketMs;
  const buckets = new Map();
  const models = new Map();
  const operations = new Map();
  for (let t = start; t <= Date.now(); t += bucketMs) buckets.set(t, { timestamp: new Date(t).toISOString(), total: 0, models: {} });
  for (const event of relevant) {
    const key = Math.floor(Date.parse(event.timestamp) / bucketMs) * bucketMs;
    const bucket = buckets.get(key);
    if (bucket) { bucket.total++; bucket.models[event.model] = (bucket.models[event.model] || 0) + 1; }
    const model = models.get(event.model) || { name: event.model, calls: 0, errors: 0, durationMs: 0 };
    model.calls++; model.errors += event.status >= 400 ? 1 : 0; model.durationMs += event.durationMs || 0; models.set(event.model, model);
    const op = operations.get(event.operation) || { name: event.operation, calls: 0, errors: 0, durationMs: 0 };
    op.calls++; op.errors += event.status >= 400 ? 1 : 0; op.durationMs += event.durationMs || 0; operations.set(event.operation, op);
  }
  const sort = (a, b) => b.calls - a.calls;
  return { rangeHours, total: relevant.length, buckets: [...buckets.values()], models: [...models.values()].sort(sort), operations: [...operations.values()].sort(sort), recent: relevant.slice(-30).reverse(), imported, importError };
}

function powerHistory(rangeHours) {
  const from = Date.now() - rangeHours * 3600_000;
  // Keep one preceding event so the browser knows the state at the start of its range.
  let previous = null;
  const relevant = [];
  for (const event of powerEvents) {
    if (Date.parse(event.timestamp) < from) previous = event;
    else relevant.push(event);
  }
  return { from: new Date(from).toISOString(), events: previous ? [previous, ...relevant] : relevant };
}

function idleHistory(rangeHours) {
  const from = Date.now() - rangeHours * 3600_000;
  return { from: new Date(from).toISOString(), events: idleEvents.filter((event) => Date.parse(event.timestamp) >= from) };
}

async function getOllama(pathname) {
  const response = await fetch(new URL(pathname, upstream));
  if (!response.ok) throw new Error(`Ollama returned ${response.status}`);
  return response.json();
}

async function liveStatus() {
  const [loadedResult, tagsResult, gpuResult] = await Promise.allSettled([getOllama('/api/ps'), getOllama('/api/tags'), getGpuStatus()]);
  const error = [loadedResult, tagsResult].find((r) => r.status === 'rejected');
  return {
    connected: !error,
    error: error ? error.reason.message : '',
    loaded: loadedResult.status === 'fulfilled' ? loadedResult.value.models || [] : [],
    installedModels: tagsResult.status === 'fulfilled' ? (tagsResult.value.models || []).length : 0,
    gpu: gpuResult.status === 'fulfilled' ? gpuResult.value : null,
    host: upstream.href.replace(/\/$/, ''),
    cpuCount: os.cpus().length,
    memory: { total: os.totalmem(), free: os.freemem() }
  };
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    // Keep the body intact when proxying. Images and other multimodal payloads
    // can exceed a small arbitrary limit, and must not be truncated.
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function proxyRequest(req, res) {
  const began = Date.now();
  let body = Buffer.alloc(0);
  try { body = await readRequestBody(req); } catch { res.writeHead(400).end('Bad request'); return; }
  let model = 'なし';
  try { model = JSON.parse(body.toString('utf8')).model || model; } catch { /* non-JSON API request */ }
  presence.noteProxyRequest({ remoteAddress: req.socket.remoteAddress, url: req.url, model });
  const headers = { ...req.headers, host: upstream.host, 'content-length': String(body.length) };
  const upstreamReq = http.request({ protocol: upstream.protocol, hostname: upstream.hostname, port: upstream.port, method: req.method, path: req.url, headers, ...(upstreamIsLoopback && { localAddress: '127.0.0.2' }) }, (upstreamRes) => {
    res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
    upstreamRes.pipe(res);
    const record = () => appendEvent({ timestamp: new Date().toISOString(), model, operation: operationFor(req.url), method: req.method, path: req.url.split('?')[0], status: upstreamRes.statusCode || 0, durationMs: Date.now() - began, client: req.socket.remoteAddress || '', source: 'proxy' });
    upstreamRes.once('end', record);
    upstreamRes.once('aborted', record);
  });
  upstreamReq.once('error', (error) => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: `Ollama upstream unavailable: ${error.message}` }));
    appendEvent({ timestamp: new Date().toISOString(), model, operation: operationFor(req.url), method: req.method, path: req.url.split('?')[0], status: 502, durationMs: Date.now() - began, client: req.socket.remoteAddress || '', source: 'proxy' });
  });
  upstreamReq.end(body);
}

const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
// The dashboard can declare a work hold on the NAS, so refuse requests that did not come from a page we served
// (DNS rebinding / another website posting to localhost).
function isSameOriginRequest(req) {
  const host = String(req.headers.host || '');
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return false;
  const origin = req.headers.origin;
  return !origin || origin === `http://${host}`;
}

async function handlePresenceApi(req, res, url) {
  if (!isSameOriginRequest(req)) return asJson(res, { error: 'forbidden' }, 403);
  if (url.pathname === '/monitor/api/presence' && req.method === 'GET') {
    const snapshot = url.searchParams.has('refresh') ? await presence.refresh() : presence.getSnapshot();
    return asJson(res, { ...snapshot, sleepGuard: { active: sleepGuard.active, running: sleepGuard.running, reasons: sleepGuard.reasons } });
  }
  if (url.pathname === '/monitor/api/gpu-services' && req.method === 'GET') {
    return asJson(res, await gpuServices.getStatus());
  }
  if (url.pathname === '/monitor/api/strata-quant' && req.method === 'GET') return asJson(res, modelSessions.quantSettings());
  if (url.pathname === '/monitor/api/strata-uncensored' && req.method === 'GET') return asJson(res, modelSessions.orcaSettings());
  if (url.pathname === '/monitor/api/strata-uncensored-iq2xxs' && req.method === 'GET') return asJson(res, modelSessions.orcaIQ2Settings());
  if (url.pathname === '/monitor/api/strata-uncensored-iq2xxs/setup' && req.method === 'POST') {
    try { return asJson(res, await modelSessions.startOrcaIQ2Setup(), 202); }
    catch (error) { return asJson(res, { error: error.message, code: error.code }, error.status || 500); }
  }
  if (url.pathname === '/monitor/api/strata-uncensored/setup' && req.method === 'POST') {
    try { return asJson(res, await modelSessions.startOrcaSetup(), 202); }
    catch (error) { return asJson(res, { error: error.message, code: error.code }, error.status || 500); }
  }
  if (url.pathname === '/monitor/api/maya' && req.method === 'GET') return asJson(res, modelSessions.mayaSettings());
  if (url.pathname === '/monitor/api/maya/extra' && req.method === 'GET') return asJson(res, modelSessions.mayaExtraSettings());
  if (url.pathname === '/monitor/api/maya/extra/setup' && req.method === 'POST') {
    if (modelSessions.hasActive()) return asJson(res, { error: 'Release the active model session before setup' }, 409);
    let input; try { input = JSON.parse((await readRequestBody(req)).toString('utf8')); } catch { return asJson(res, { error: 'Invalid JSON' }, 400); }
    try { return asJson(res, await modelSessions.startMayaExtraSetup(input.model), 202); }
    catch (error) { return asJson(res, { error: error.message, code: error.code }, error.status || 500); }
  }
  if (url.pathname === '/monitor/api/maya/setup' && req.method === 'POST') {
    if (modelSessions.hasActive()) return asJson(res, { error: 'Release the active model session before setup' }, 409);
    try { return asJson(res, await modelSessions.startMayaSetup(), 202); }
    catch (error) { return asJson(res, { error: error.message, code: error.code }, error.status || 500); }
  }
  if (url.pathname === '/monitor/api/maya/vision-setup' && req.method === 'POST') {
    if (modelSessions.hasActive()) return asJson(res, { error: 'Release the active model session before setup' }, 409);
    try { return asJson(res, await modelSessions.startMayaVisionSetup(), 202); }
    catch (error) { return asJson(res, { error: error.message, code: error.code }, error.status || 500); }
  }
  if (url.pathname === '/monitor/api/strata-quant' && req.method === 'POST') {
    let input;
    try { input = JSON.parse((await readRequestBody(req)).toString('utf8')); } catch { return asJson(res, { error: 'Invalid JSON' }, 400); }
    try { return asJson(res, modelSessions.setStrataQuant(input.quant)); }
    catch (error) { return asJson(res, { error: error.message, code: error.code }, error.status || 500); }
  }
  if (url.pathname === '/monitor/api/strata-quant/setup' && req.method === 'POST') {
    if (modelSessions.hasActive()) return asJson(res, { error: 'Release the active model session before setup' }, 409);
    try { return asJson(res, await modelSessions.startQuantSetup(), 202); }
    catch (error) { return asJson(res, { error: error.message, code: error.code }, error.status || 500); }
  }
  async function sglangStatus() {
    const [sglang, gpu] = await Promise.all([sglangServices.status(), gpuServices.getStatus()]);
    // A SGLang start is permitted only after every managed auxiliary service has
    // stopped and released its health endpoint.  An unknown task state is not a
    // safe substitute for a release confirmation.
    const gpuReleased = !gpu.supported || (!gpu.taskError && gpu.services.every((service) => service.running === false && !service.health));
    return { ...sglang, gpuReleased, gpuReleaseDetail: gpuReleased ? 'Whisper・Reranker は GPU を解放済みです' : 'Whisper・Reranker の停止と GPU 解放を確認中です' };
  }
  if (url.pathname === '/monitor/api/sglang-services' && req.method === 'GET') return asJson(res, await sglangStatus());
  if (url.pathname === '/monitor/api/sglang-services' && req.method === 'POST') {
    if (modelSessions.hasActive()) return asJson(res, { error: 'OPM model session is active' }, 409);
    if (modelSessions.mayaSettings().setup.state === 'running') return asJson(res, { error: 'Project Maya setup is running' }, 409);
    let input;
    try { input = JSON.parse((await readRequestBody(req)).toString('utf8')); } catch { return asJson(res, { error: 'invalid JSON' }, 400); }
    try {
      if (input.model) {
        const before = await sglangStatus();
        if (!before.gpuReleased) return asJson(res, { error: before.gpuReleaseDetail, ...before }, 409);
        await sglangServices.select(input.model);
      } else await sglangServices.stopAll();
      return asJson(res, await sglangStatus());
    } catch (error) { return asJson(res, { code: error.code || 'control_failed', error: error.message }, error.status || (error.code === 'BAD_REQUEST' ? 400 : error.code === 'NO_WORK_HOLD' || error.code === 'STARTING' ? 409 : 502)); }
  }
  if (url.pathname === '/monitor/api/work-hold' && req.method === 'POST') {
    if (modelSessions.hasActive()) return asJson(res, { error: 'OPM model session is active' }, 409);
    let input;
    try { input = JSON.parse((await readRequestBody(req)).toString('utf8')); } catch { return asJson(res, { error: 'JSON が不正です' }, 400); }
    try {
      // On release, stop the GPU-exclusive workload before allowing auxiliary
      // services to resume.  This avoids a transient SGLang/Whisper overlap.
      if (Number(input.minutes) === 0) await sglangServices.setWorkHold(0);
      const snapshot = await presence.setWorkHold(input.minutes, input.reason);
      let services;
      try { services = await gpuServices.setWorkHold(input.minutes); }
      catch (error) {
        // A route fence without releasing the local GPU is worse than refusing
        // the declaration, so undo the NKS declaration if task control failed.
        await presence.setWorkHold(0).catch(() => {});
        throw error;
      }
      // Make the SGLang selector eligible only after Whisper/Reranker have
      // successfully stopped.  Release has already stopped SGLang above.
      if (Number(input.minutes) > 0) await sglangServices.setWorkHold(input.minutes);
      return asJson(res, { ...snapshot, gpuServices: services });
    }
    catch (error) {
      const status = error.code === 'BAD_REQUEST' ? 400 : error.code === 'UNCONFIGURED' ? 503 : 502;
      return asJson(res, { error: error.message, snapshot: presence.getSnapshot() }, status);
    }
  }
  return asJson(res, { error: 'not found' }, 404);
}

const monitor = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/monitor/api/presence' || url.pathname === '/monitor/api/work-hold' || url.pathname === '/monitor/api/gpu-services' || url.pathname === '/monitor/api/sglang-services' || url.pathname.startsWith('/monitor/api/strata-quant') || url.pathname.startsWith('/monitor/api/strata-uncensored') || url.pathname.startsWith('/monitor/api/maya')) {
    return handlePresenceApi(req, res, url).catch((error) => asJson(res, { error: error.message }, 500));
  }
  if (url.pathname === '/monitor/api/summary') return asJson(res, aggregate(Number(url.searchParams.get('hours')) || 24, url.searchParams.get('include_non_work') === '1'));
  if (url.pathname === '/monitor/api/power-history') return asJson(res, powerHistory(Number(url.searchParams.get('hours')) || 24));
  if (url.pathname === '/monitor/api/idle-history') return asJson(res, idleHistory(Number(url.searchParams.get('hours')) || 24));
  if (url.pathname === '/monitor/api/live') { try { return asJson(res, await liveStatus()); } catch (e) { return asJson(res, { connected: false, error: e.message }, 502); } }
  if (url.pathname === '/monitor/api/config') return asJson(res, { monitorPort, proxyPort, proxyHost, logDir, upstream: upstream.href.replace(/\/$/, ''), gpuServices: gpuServices.getSnapshot() });
  const file = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\//, '');
  const target = path.resolve(publicDir, file);
  if (!target.startsWith(publicDir + path.sep) && target !== path.join(publicDir, 'index.html')) return res.writeHead(403).end();
  try { const bytes = await fsp.readFile(target); res.writeHead(200, { 'content-type': contentTypes[path.extname(target)] || 'application/octet-stream' }); res.end(bytes); }
  catch { res.writeHead(404).end('Not found'); }
});

const control = http.createServer(async (req, res) => {
  function controlBody() {
    return new Promise((resolve, reject) => {
      let bytes = 0;
      const chunks = [];
      req.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > 8192) reject(Object.assign(new Error('Control request too large'), { status: 413, code: 'bad_request' }));
        else chunks.push(chunk);
      });
      req.on('end', () => {
        if (bytes > 8192) return;
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch (error) { reject(error); }
      });
      req.on('error', reject);
    });
  }
  try {
    const pathname = new URL(req.url, 'http://control.local').pathname;
    const match = /^\/control\/v1\/model-sessions\/([^/]+)$/.exec(pathname);
    if (pathname === '/v1/models' && req.method === 'GET')
      return asJson(res, modelSessions.models());
    if (pathname === '/control/v1/model-sessions/availability' && req.method === 'GET')
      return asJson(res, await modelSessions.availability());
    if (pathname === '/control/v1/model-sessions' && req.method === 'POST') {
      const input = await controlBody();
      return asJson(res, await modelSessions.create(input), 202);
    }
    if (match && req.method === 'GET') return asJson(res, modelSessions.get(match[1]));
    if (match && req.method === 'PUT') {
      const input = await controlBody();
      return asJson(res, await modelSessions.extend(match[1], input.ttl_seconds));
    }
    if (match && req.method === 'DELETE') return asJson(res, await modelSessions.release(match[1]));
    return asJson(res, { code: 'not_found', message: 'Unknown control endpoint' }, 404);
  } catch (error) {
    const status = error instanceof SyntaxError ? 400 : error.status || 500;
    return asJson(res, { code: error instanceof SyntaxError ? 'bad_request' : error.code || 'control_failed', message: error.message,
      ...(status === 409 || status === 503 ? { retry_after_s: 30 } : {}) }, status);
  }
});

async function main() {
  await fsp.mkdir(dataDir, { recursive: true });
  await loadSavedEvents();
  await loadSavedPowerEvents();
  await loadSavedIdleEvents();
  monitor.listen(monitorPort, '127.0.0.1', () => console.log(`Monitor: http://127.0.0.1:${monitorPort}`));
  if (process.env.CONTROL_ENABLED === '1' || only3090Q2) control.listen(controlPort, controlHost,
    () => console.log(`Model control: http://${controlHost}:${controlPort}`));
  if (process.env.CONTROL_ENABLED === '1' || only3090Q2) {
    if (only3090Q2) {
      try {
        execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File',
          path.join(root, 'scripts', 'Ensure-Strata-Q2-Firewall.ps1')], { windowsHide: true, timeout: 15000 });
      } catch (error) { console.error('Q2_0 NAS firewall setup failed:', error.message); }
    }
    const gatewayHost = only3090Q2 ? '0.0.0.0' : controlHost;
    inferenceGateway.listen(8082, gatewayHost,
      () => console.log(`Model inference gateway: http://${gatewayHost}:8082`));
  }
  http.createServer(proxyRequest).listen(proxyPort, proxyHost, () => console.log(`Ollama capture proxy: http://${proxyHost}:${proxyPort} -> ${upstream.href}`));
  importOllamaLogs().then(() => console.log(`Imported ${imported} historic access-log events from ${logDir}`));
  presence.start();
  console.log(presence.getSnapshot().configured ? `NKS presence: host ${process.env.NKS_HOST_ID} -> ${process.env.NKS_URL}` : 'NKS presence: not configured (set NKS_URL / NKS_API_KEY / NKS_HOST_ID); local measurements only');
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { sleepGuard.stop(); presence.stop(); process.exit(0); });
main().catch((error) => { console.error(error); process.exitCode = 1; });
