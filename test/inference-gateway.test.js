'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createInferenceGateway } = require('../inference-gateway');

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server.address().port;
}

test('8082 gateway lists choices and maps the selected ID to the backend model', async (t) => {
  const backend = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ path: req.url, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
  });
  const backendPort = await listen(backend);
  t.after(() => backend.close());
  const gateway = createInferenceGateway({
    modelSessions: {
      models: () => ({ object: 'list', data: [{ id: 'qwen38' }] }),
      activeModel: () => 'qwen38', hasActive: () => true
    },
    sglangServices: { status: async () => ({ models: [] }) },
    backends: { qwen38: { port: backendPort, model: 'qwen3.8-27b' } }
  });
  const gatewayPort = await listen(gateway);
  t.after(() => gateway.close());
  const base = `http://127.0.0.1:${gatewayPort}`;
  const catalog = await (await fetch(`${base}/v1/models`)).json();
  assert.deepEqual(catalog.data.map(({ id }) => id), ['qwen38']);
  const response = await fetch(`${base}/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'qwen38', messages: [{ role: 'user', content: 'hello' }] })
  });
  assert.equal(response.status, 200);
  const forwarded = await response.json();
  assert.equal(forwarded.path, '/v1/chat/completions');
  assert.equal(forwarded.body.model, 'qwen3.8-27b');
  const mismatch = await fetch(`${base}/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'strata128k' })
  });
  assert.equal(mismatch.status, 409);
});

test('gateway does not forward while a session is still starting', async (t) => {
  const gateway = createInferenceGateway({
    modelSessions: { models: () => ({ object: 'list', data: [] }), activeModel: () => null, hasActive: () => true },
    sglangServices: { status: async () => { throw new Error('must not inspect dashboard fallback'); } }
  });
  const port = await listen(gateway);
  t.after(() => gateway.close());
  const response = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'qwen38' })
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, 'model_not_ready');
});

test('3090 Q2 model list advertises the on-demand model', async (t) => {
  let running = false;
  const gateway = createInferenceGateway({
    modelSessions: { models: () => ({ object: 'list', data: [{ id: 'qfnq2', ready: false }] }),
      activeModel: () => null, hasActive: () => false },
    sglangServices: { status: async () => ({ selected: running ? 'qfnq2' : null,
      models: [{ id: 'qfnq2', running }] }) },
    q2Mode: true
  });
  const port = await listen(gateway);
  t.after(() => gateway.close());
  const base = `http://127.0.0.1:${port}`;
  assert.equal((await fetch(`${base}/v1/models`)).status, 200);
  running = true;
  const response = await fetch(`${base}/v1/models`);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data.map((item) => item.id), ['qwen3.8-flash-next-q2_0']);
  assert.equal((await fetch(`${base}/control/v1/model-sessions`)).status, 404);
});

test('3090 Q2 starts one session for concurrent external inference requests', async (t) => {
  let starts = 0;
  let ready = false;
  const backend = http.createServer(async (req, res) => {
    for await (const _chunk of req) { /* drain */ }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ model: 'qwen3.8-flash-next-q2_0' }));
  });
  const backendPort = await listen(backend);
  t.after(() => backend.close());
  const gateway = createInferenceGateway({ q2Mode: true,
    modelSessions: {
      activeModel: () => ready ? 'qfnq2' : null, hasActive: () => ready,
      create: async () => { starts++; ready = true; return { session_id: 'q2-test' }; },
      get: () => ({ state: 'ready' })
    },
    sglangServices: { status: async () => ({ selected: null, models: [{ id: 'qfnq2', running: false }] }) },
    backends: { qfnq2: { port: backendPort, model: 'qwen3.8-flash-next-q2_0' } }
  });
  const port = await listen(gateway);
  t.after(() => gateway.close());
  const requests = Array.from({ length: 2 }, () => fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'qwen3.8-flash-next-q2_0', messages: [] })
  }));
  const responses = await Promise.all(requests);
  assert.deepEqual(responses.map((response) => response.status), [200, 200]);
  assert.equal(starts, 1);
});

test('3090 gateway uses a manually running SC117 model without starting the base Q2 session', async (t) => {
  let starts = 0;
  const backend = http.createServer(async (req, res) => {
    for await (const _chunk of req) { /* drain */ }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ model: 'qwen3.8-flash-next-sc117-abliterated-q2_0' }));
  });
  const backendPort = await listen(backend);
  t.after(() => backend.close());
  const gateway = createInferenceGateway({ q2Mode: true,
    modelSessions: { activeModel: () => null, hasActive: () => false,
      create: async () => { starts++; throw new Error('must not auto start'); } },
    sglangServices: { status: async () => ({ selected: 'qfnsc117q2',
      models: [{ id: 'qfnsc117q2', running: true }] }) },
    backends: { qfnq2: { model: 'qwen3.8-flash-next-q2_0' },
      qfnsc117q2: { port: backendPort, model: 'qwen3.8-flash-next-sc117-abliterated-q2_0' } }
  });
  const port = await listen(gateway);
  t.after(() => gateway.close());
  const response = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'qwen3.8-flash-next-sc117-abliterated-q2_0', messages: [] })
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).model, 'qwen3.8-flash-next-sc117-abliterated-q2_0');
  assert.equal(starts, 0);
});

test('8082 gateway forwards model session control requests', async (t) => {
  const control = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.writeHead(202, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ path: req.url, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
  });
  const controlPort = await listen(control);
  t.after(() => control.close());
  const gateway = createInferenceGateway({
    modelSessions: { models: () => ({ object: 'list', data: [] }), activeModel: () => null, hasActive: () => false },
    sglangServices: { status: async () => ({ models: [] }) }, controlPort
  });
  const port = await listen(gateway);
  t.after(() => gateway.close());
  const response = await fetch(`http://127.0.0.1:${port}/control/v1/model-sessions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'qwen3coder', ttl_seconds: 1800, request_id: 'test' })
  });
  assert.equal(response.status, 202);
  const forwarded = await response.json();
  assert.equal(forwarded.path, '/control/v1/model-sessions');
  assert.equal(forwarded.body.model, 'qwen3coder');
});

test('8082 gateway forwards /v1/systemone to OneJev and rewrites the model to the effective name', async (t) => {
  const backend = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ path: req.url, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
  });
  const backendPort = await listen(backend);
  t.after(() => backend.close());
  const gateway = createInferenceGateway({
    modelSessions: { models: () => ({ object: 'list', data: [] }), activeModel: () => 'onejev9b', hasActive: () => true },
    sglangServices: { status: async () => ({ models: [] }) },
    backends: { onejev9b: { port: backendPort, model: 'onejev1.6-9b' } }
  });
  const gatewayPort = await listen(gateway);
  t.after(() => gateway.close());
  const base = `http://127.0.0.1:${gatewayPort}`;
  const sent = { model: 'onejev9b', state: { question: 'q' }, questions: { best: { type: 'choice', criteria: { 0: 'a' } } } };
  const response = await fetch(`${base}/v1/systemone`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sent) });
  assert.equal(response.status, 200);
  const forwarded = await response.json();
  assert.equal(forwarded.path, '/v1/systemone');
  assert.equal(forwarded.body.model, 'onejev1.6-9b');
  assert.deepEqual(forwarded.body.questions, sent.questions);
  const mismatch = await fetch(`${base}/v1/systemone`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...sent, model: 'qwen38' }) });
  assert.equal(mismatch.status, 409);
});
