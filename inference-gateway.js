'use strict';

const http = require('node:http');
const fs = require('node:fs');

const BACKENDS = {
  qfnq2: { port: 8080, model: 'qwen3.8-flash-next-q2_0', configFile: 'C:/Users/omik/AppData/Local/Strata/launch/q2_0-128k.json' },
  qfnsc117q2: { port: 8080, model: 'qwen3.8-flash-next-sc117-abliterated-q2_0', configFile: 'C:/Users/omik/AppData/Local/Strata/launch/sc117-abliterated-q2_0-32k.json' },
  strata128k: { port: 18082, model: 'qwen3.8-flash-next-iq2_xs' },
  strata128kvision: { port: 18082, model: 'orcarouter-qwen3.8-flash-next-uncensored-iq2_xxs' },
  strata128kuncensored: { port: 18082, model: 'orcarouter-qwen3.8-flash-next-uncensored-iq3_xxs' },
  strata128kuncensoredvision: { port: 18082, model: 'orcarouter-qwen3.8-flash-next-uncensored-iq2_xxs' },
  qwen38: { port: 30000, model: 'qwen3.8-27b' },
  qwen3coder: { port: 30001, model: 'qwen3-coder-30b' },
  glm53flash: { port: 8080, model: 'glm-5.3-flash' },
  glm53flashvision: { port: 8080, model: 'glm-5.3-flash' },
  deepseekflashvision: { port: 8080, model: 'deepseek-v4.1-flash' },
  minimaxflash: { port: 8080, model: 'minimax-m3.1-flash' },
  inkling2small: { port: 8080, model: 'inkling-2-small' },
  // Flide inside WSL2; reached through localhost forwarding like SGLang.
  onejev9b: { port: 8083, model: 'onejev1.6-9b' }
};

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function createInferenceGateway({ modelSessions, sglangServices, controlPort = 11502, backends = BACKENDS, q2Mode = false, prepareQ2 = async () => {} }) {
  // Strata's served model name depends on the quant chosen on this PC, so ask the session catalog.
  const servedModelFor = (id, backend) => {
    try { return modelSessions?.models?.().data?.find((m) => m.id === id)?.inference_model || backend.model; }
    catch { return backend.model; }
  };
  let q2Startup = null;
  async function ensureQ2Ready() {
    if (modelSessions.activeModel() === 'qfnq2') return;
    if (!q2Startup) q2Startup = (async () => {
      await prepareQ2();
      const started = await modelSessions.create({ model: 'qfnq2', ttl_seconds: 1800, request_id: `qfnq2-gateway-${Date.now()}` });
      for (let i = 0; i < 600; i++) {
        const state = modelSessions.get(started.session_id);
        if (state.state === 'ready') return;
        if (state.state === 'failed' || state.state === 'idle') throw new Error(state.error || 'Q2_0 startup failed');
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      throw new Error('Q2_0 startup timed out');
    })().finally(() => { q2Startup = null; });
    await q2Startup;
  }
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://gateway.local');
    if (url.pathname === '/v1/models' && req.method === 'GET') {
      if (!q2Mode) return json(res, 200, modelSessions.models());
      return json(res, 200, { object: 'list', data: [{ id: backends.qfnq2.model, object: 'model' }] });
    }
    if (url.pathname === '/control/v1/model-sessions' || url.pathname.startsWith('/control/v1/model-sessions/')) {
      if (q2Mode) return json(res, 404, { error: { code: 'not_found', message: 'Use the local control API' } });
      const upstream = http.request({ host: '127.0.0.1', port: controlPort, path: req.url, method: req.method,
        headers: { ...req.headers, host: `127.0.0.1:${controlPort}` } }, (reply) => {
        res.writeHead(reply.statusCode, reply.headers);
        reply.pipe(res);
      });
      upstream.on('error', (error) => { if (!res.headersSent) json(res, 502, { error: { code: 'control_unavailable', message: error.message } }); else res.destroy(error); });
      req.pipe(upstream);
      return;
    }
    if (!url.pathname.startsWith('/v1/') && url.pathname !== '/health')
      return json(res, 404, { error: { code: 'not_found', message: 'Unknown inference endpoint' } });
    try {
      if (q2Mode && req.method === 'POST' && url.pathname === '/v1/chat/completions' && (!modelSessions.hasActive() || q2Startup)) {
        const manual = await sglangServices.status();
        if (!manual.models.some((item) => item.running)) await ensureQ2Ready();
      }
      let selected = modelSessions.activeModel();
      if (!selected && !modelSessions.hasActive()) {
        const state = await sglangServices.status();
        selected = state.models.find((item) => item.id === state.selected && item.running)?.id ||
          (state.models.filter((item) => item.running).length === 1 ? state.models.find((item) => item.running).id : null);
      }
      const backend = backends[selected] && selected.startsWith('strata')
        ? { ...backends[selected], model: modelSessions.activeInferenceModel() || backends[selected].model }
        : backends[selected];
      if (!backend) return json(res, 503, { error: { code: 'model_not_ready', message: 'No model is ready on port 8082' } });
      if (url.pathname === '/health') return json(res, 200, { status: 'ok', model: selected });

      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 32 * 1024 * 1024) return json(res, 413, { error: { code: 'bad_request', message: 'Request body too large' } });
        chunks.push(chunk);
      }
      let body = Buffer.concat(chunks);
      if (body.length && String(req.headers['content-type'] || '').includes('application/json')) {
        let payload;
        try { payload = JSON.parse(body.toString('utf8')); }
        catch { return json(res, 400, { error: { code: 'bad_request', message: 'Invalid JSON' } }); }
        const servedModel = servedModelFor(selected, backend);
        if (payload.model && payload.model !== selected && payload.model !== servedModel)
          return json(res, 409, { error: { code: 'model_mismatch', message: `Active model is ${selected}` } });
        if (payload.model) payload.model = servedModel;
        body = Buffer.from(JSON.stringify(payload));
      }
      const headers = { ...req.headers, host: `127.0.0.1:${backend.port}`, 'content-length': body.length };
      delete headers['transfer-encoding'];
      if (backend.configFile) {
        // The Strata server wants its own API key; keep it on this host and add it here.
        let key = '';
        try { key = String(JSON.parse(fs.readFileSync(backend.configFile, 'utf8').replace(/^﻿/, '')).api_key || ''); } catch { /* reported below */ }
        if (!key) return json(res, 503, { error: { code: 'backend_key_missing', message: 'Backend API key is unavailable' } });
        headers.authorization = `Bearer ${key}`;
      }
      const upstream = http.request({ host: '127.0.0.1', port: backend.port, path: req.url, method: req.method, headers }, (reply) => {
        res.writeHead(reply.statusCode, reply.headers);
        reply.pipe(res);
      });
      upstream.on('error', (error) => { if (!res.headersSent) json(res, 502, { error: { code: 'upstream_unavailable', message: error.message } }); else res.destroy(error); });
      res.on('close', () => { if (!res.writableFinished) upstream.destroy(); });
      upstream.end(body);
    } catch (error) {
      if (!res.headersSent) json(res, error.status || 500, { error: { code: error.code || 'gateway_failed', message: error.message } });
    }
  });
}

module.exports = { createInferenceGateway };
