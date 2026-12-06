'use strict';

const fault = (status, code, message) => Object.assign(new Error(message), { status, code });

// 常駐の小さいモデル（bge-m3 約 0.6GB など）は Q2_0 約 18GB と同居できるので busy にしない。
// 載っているモデルの VRAM 合計がこの値未満なら許容する（既定 2GB）。
const DEFAULT_RESIDENT_LIMIT_BYTES = 2 * 1024 ** 3;

function createOllamaGpuCheck(urls, { request = fetch, residentLimitBytes = DEFAULT_RESIDENT_LIMIT_BYTES } = {}) {
  const targets = [...new Set(urls.map((url) => new URL(url).origin))];
  return async function checkOllamaGpu() {
    for (const base of targets) {
      let response;
      try {
        response = await request(`${base}/api/ps`, { signal: AbortSignal.timeout(3000) });
      } catch (error) {
        if (error.cause?.code === 'ECONNREFUSED') continue;
        throw fault(503, 'state_unavailable', `Ollama ${base} の状態を確認できません: ${error.message}`);
      }
      if (!response.ok) throw fault(503, 'state_unavailable', `Ollama ${base} /api/ps returned ${response.status}`);
      let body;
      try { body = await response.json(); } catch { throw fault(503, 'state_unavailable', `Ollama ${base} returned invalid JSON`); }
      if (!Array.isArray(body.models)) throw fault(503, 'state_unavailable', `Ollama ${base} returned an invalid /api/ps response`);
      const vramBytes = body.models.reduce((sum, m) => sum + (Number(m.size_vram ?? m.size) || 0), 0);
      if (body.models.length && vramBytes >= residentLimitBytes)
        throw fault(409, 'gpu_busy', `Ollama ${base} にモデルがロードされています（VRAM ${(vramBytes / 1024 ** 3).toFixed(1)}GB）`);
    }
  };
}

module.exports = { createOllamaGpuCheck, DEFAULT_RESIDENT_LIMIT_BYTES };
