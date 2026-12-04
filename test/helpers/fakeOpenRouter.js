/**
 * Test doubles for the worker's environment: a fake OpenRouter behind fetch,
 * an in-memory key store, and a minimal chrome.* surface.
 */
import { __setBackendForTests, saveApiKey } from '../../src/worker/ai/keyStore.js';

export const TEST_KEY = 'sk-or-v1-' + 'a'.repeat(64);

/**
 * Installs a fake fetch. `reply(body)` decides the assistant content per request.
 * @param {{ reply?: (body: any) => string, status?: (url: string, init: any) => number }} [opts]
 */
export function installFakeFetch({ reply, status } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: String(url), init, body });
    const code = status?.(String(url), init) ?? 200;
    const json = String(url).endsWith('/models')
      ? { data: [
          { id: 'anthropic/claude-haiku-5.5', name: 'Claude Haiku', architecture: { output_modalities: ['text'] }, pricing: { prompt: '0.000001', completion: '0.000005' } },
          { id: 'anthropic/claude-haiku-5.5:batch', name: 'Batch', architecture: { output_modalities: ['text'] } },
          { id: 'acme/painter', name: 'Image only', architecture: { output_modalities: ['image'] } },
          { id: 'free/llm:free', name: 'Free LLM', architecture: { output_modalities: ['text'] }, pricing: { prompt: '0', completion: '0' } },
        ] }
      : code !== 200
        ? { error: { message: `failure ${code}` } }
        : String(url).endsWith('/key')
        ? { data: { label: 'test' } }
        : { choices: [{ message: { content: (reply ?? defaultReply)(body) } }] };
    return {
      ok: code >= 200 && code < 300,
      status: code,
      json: async () => json,
    };
  };
  return calls;
}

function defaultReply(body) {
  const last = body.messages.at(-1).content;
  if (/JSON array/.test(last)) return JSON.stringify(['more']);
  return JSON.stringify({ needsReply: true, reason: 'r', summary: 's', replies: ['reply'] });
}

/** Fresh in-memory key store, optionally with a key already saved. */
export async function installKeyStore({ withKey = true } = {}) {
  const map = new Map();
  __setBackendForTests(map);
  if (withKey) await saveApiKey(TEST_KEY);
  return map;
}

export function installChrome({ listeners = [] } = {}) {
  const local = new Map();
  const sync = new Map();
  const area = (m) => ({
    get: (keys, cb) => {
      let out = {};
      if (typeof keys === 'string') { if (m.has(keys)) out[keys] = m.get(keys); }
      else if (keys && typeof keys === 'object') {
        out = { ...keys };
        for (const k of Object.keys(keys)) if (m.has(k)) out[k] = m.get(k);
      }
      if (cb) cb(out);
      return Promise.resolve(out);
    },
    set: (items, cb) => { for (const [k, v] of Object.entries(items)) m.set(k, v); cb?.(); return Promise.resolve(); },
  });
  globalThis.chrome = {
    runtime: {
      id: 'ext-id',
      getURL: (p) => `chrome-extension://ext-id/${p}`,
      onMessage: { addListener: (fn) => listeners.push(fn) },
      getPlatformInfo: () => {},
      lastError: undefined,
    },
    storage: { local: area(local), sync: area(sync) },
  };
  return { listeners, local, sync };
}

export function uninstallAll() {
  delete globalThis.chrome;
  delete globalThis.fetch;
  __setBackendForTests(null);
}
