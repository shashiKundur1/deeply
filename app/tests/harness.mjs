// Shared harness: localStorage polyfill + one module graph + env helpers.
import fs from 'node:fs';
globalThis.localStorage = {
  _s: {}, getItem(k) { return this._s[k] ?? null; },
  setItem(k, v) { this._s[k] = v; }, removeItem(k) { delete this._s[k]; },
  clear() { this._s = {}; },
};
// Node's fetch cannot read file:// URLs; the WebView resolves bundled assets over http.
// Shim it so modules that fetch their own assets (kb.ts) run their real code path here.
const _fetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input?.url ?? String(input);
  if (url.startsWith('file://')) {
    // Vite rewrites new URL('../assets/...', import.meta.url) at build time; in the
    // test bundle it resolves relative to tests/dist, so remap to the real source.
    const fixed = url.replace(/\/tests\/(dist\/)?assets\//, '/src/assets/');
    const buf = fs.readFileSync(new URL(fixed));
    return {
      ok: true, status: 200,
      json: async () => JSON.parse(buf.toString('utf8')),
      text: async () => buf.toString('utf8'),
      arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    };
  }
  return _fetch(input, init);
};
/**
 * Minimal Web Audio stand-in. Node has no AudioContext, so this lets the real
 * scheduling and playback code run headlessly: buffers are allocated, sources are
 * started, and onended fires on a timer as it would in a browser.
 */
globalThis.AudioContext = class {
  constructor(opts = {}) {
    this.sampleRate = opts.sampleRate ?? 44100;
    this.state = 'running';
    this.currentTime = 0;
    this.destination = {};
    this._t0 = Date.now();
  }
  get _now() { return (Date.now() - this._t0) / 1000; }
  async resume() { this.state = 'running'; }
  async close() { this.state = 'closed'; }
  createBuffer(channels, frames, rate) {
    const data = new Float32Array(frames);
    return { duration: frames / rate, length: frames, sampleRate: rate, getChannelData: () => data };
  }
  /** The microphone side: enough for listen() to wire itself up headlessly. */
  createMediaStreamSource() { return { connect() {} }; }
  createScriptProcessor() {
    const node = { onaudioprocess: null, connect() {}, disconnect() {} };
    return node;
  }
  createBufferSource() {
    const src = {
      buffer: null, onended: null, connect() {},
      start() {
        const ms = Math.min(50, (src.buffer?.duration ?? 0) * 1000);
        setTimeout(() => src.onended?.(), ms);
      },
      stop() { src.onended?.(); },
    };
    return src;
  }
};

export const app = await import('./dist/app.mjs');
const env = fs.readFileSync(new URL('../../.env', import.meta.url), 'utf8');
export const KEYS = Object.fromEntries(
  [...env.matchAll(/^([A-Z0-9_]+)=(.*)$/gm)].map((m) => [m[1], m[2].trim()]),
);
export const gem = (model, body) =>
  fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}?key=${KEYS.GEMINI_API_KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then((r) => r.json());
export const text = (j) => j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
export function reporter(name) {
  let passed = 0, failed = 0;
  const rows = [];
  return {
    check(label, ok, detail = '') { ok ? passed++ : failed++; rows.push({ label, ok, detail }); console.log(` ${ok ? '✓' : '✗'} ${label}${detail ? ' — ' + detail : ''}`); },
    metric(label, value, unit = 'ms') { rows.push({ label, metric: value, unit }); console.log(`   ${label}: ${value}${unit}`); },
    done() { console.log(`${name}: ${passed} passed, ${failed} failed`); return failed; },
  };
}
