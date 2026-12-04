/**
 * openrouter.js — The only code that talks to OpenRouter. Service worker only.
 *
 * Requests go out with no cookies, no referrer and no caching. The key is read
 * from keyStore at call time and only ever placed in the Authorization header.
 */

import { loadApiKey, redactSecrets } from './keyStore.js';
import { sanitizeModel } from '../../shared/settings.js';

const API = 'https://openrouter.ai/api/v1';
const REQUEST_TIMEOUT_MS = 60_000;
// Bump the suffix when the cached shape changes, so old entries are ignored.
const MODEL_CACHE_KEY = 'openrouterModels.v2';
const MODEL_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * Hidden thinking counts toward the answer's length. A model that thinks at
 * length can use all of it up and return no answer, so thinking is off wherever
 * it can be.
 */
const MAX_TOKENS = 4000;
/** For a second try, when the first ran out. */
export const MAX_TOKENS_RETRY = 16000;

/** Models that refused to have their thinking switched off. */
const alwaysThinks = new Set();

/** An error whose message is safe to show the user. `code` lets the UI react. */
export class OpenRouterError extends Error {
  constructor(message, code = 'OPENROUTER_ERROR', status = 0) {
    super(redactSecrets(message));
    this.name = 'OpenRouterError';
    this.code = code;
    this.status = status;
  }
}

const BASE_INIT = { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' };

function withTimeout(signal) {
  const timeout = AbortSignal.timeout?.(REQUEST_TIMEOUT_MS);
  if (!signal) return timeout;
  if (!timeout || !AbortSignal.any) return signal;
  return AbortSignal.any([signal, timeout]);
}

/** Maps an HTTP failure onto something the user can act on. */
async function failureFrom(res) {
  let detail = '';
  try {
    const body = await res.json();
    detail = body?.error?.message || '';
  } catch { /* not JSON */ }

  switch (res.status) {
    case 401:
    case 403:
      return new OpenRouterError('OpenRouter rejected the API key. Update it in the Reply Pilot popup.', 'BAD_KEY', res.status);
    case 402:
      return new OpenRouterError('Your OpenRouter account is out of credits.', 'NO_CREDITS', res.status);
    case 404:
      return new OpenRouterError(detail || 'That model is not available on OpenRouter. Pick another one.', 'BAD_MODEL', res.status);
    case 429:
      if (/per-day/i.test(detail)) {
        return new OpenRouterError('You have used up today\'s free requests on OpenRouter. Pick a paid model, or try again tomorrow.', 'DAILY_LIMIT', res.status);
      }
      return new OpenRouterError('Rate limited by OpenRouter. Wait a moment and try again.', 'RATE_LIMITED', res.status);
    default:
      return new OpenRouterError(detail || `OpenRouter returned HTTP ${res.status}.`, 'OPENROUTER_ERROR', res.status);
  }
}

/** Failures that often pass on a second try, e.g. one busy or broken provider. */
export function isTransient(err) {
  return err instanceof OpenRouterError
    && (['RATE_LIMITED', 'EMPTY', 'UNREADABLE', 'PROVIDER'].includes(err.code) || err.status >= 500);
}

function rethrowNetwork(err, signal) {
  if (signal?.aborted || err?.name === 'AbortError') {
    const abort = new Error('Aborted');
    abort.name = 'AbortError';
    throw abort;
  }
  if (err?.name === 'TimeoutError') throw new OpenRouterError('OpenRouter took too long to answer.', 'TIMEOUT');
  if (err instanceof OpenRouterError) throw err;
  throw new OpenRouterError('Could not reach OpenRouter. Check your connection.', 'NETWORK');
}

/**
 * Checks a key against OpenRouter before it is saved.
 * @param {string} apiKey
 * @returns {Promise<void>} resolves if OpenRouter accepts the key
 */
export async function verifyApiKey(apiKey) {
  let res;
  try {
    res = await fetch(`${API}/key`, {
      ...BASE_INIT,
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: withTimeout(),
    });
  } catch (err) {
    rethrowNetwork(err);
  }
  if (!res.ok) throw await failureFrom(res);
}

/**
 * One chat completion. Returns the assistant's text.
 *
 * @param {{ model: string, messages: { role: string, content: string }[], schema?: object, maxTokens?: number, signal?: AbortSignal }} opts
 * @returns {Promise<string>}
 */
export async function chatCompletion({ model, messages, schema, maxTokens = MAX_TOKENS, signal }) {
  const apiKey = await loadApiKey();
  if (!apiKey) throw new OpenRouterError('Add your OpenRouter API key in the Reply Pilot popup first.', 'NO_KEY');

  const body = {
    model: sanitizeModel(model),
    messages,
    temperature: 0.8,
    max_tokens: maxTokens,
    reasoning: alwaysThinks.has(model) ? { effort: 'low' } : { enabled: false },
  };
  if (schema) {
    body.response_format = { type: 'json_schema', json_schema: { name: 'reply_pilot', strict: false, schema } };
  }

  const send = (payload) => fetch(`${API}/chat/completions`, {
    ...BASE_INIT,
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-Title': 'Reply Pilot',
    },
    body: JSON.stringify(payload),
    signal: withTimeout(signal),
  });

  let res;
  try {
    res = await send(body);
    // Some models cannot stop thinking, and reject being told to.
    if (res.status === 400 && body.reasoning.enabled === false) {
      body.reasoning = { effort: 'low' };
      res = await send(body);
      if (res.ok) alwaysThinks.add(model);
    }
    // Some providers reject structured output outright. The prompt already
    // describes the JSON, so retry without the constraint.
    if (res.status === 400 && body.response_format) {
      delete body.response_format;
      res = await send(body);
    }
  } catch (err) {
    rethrowNetwork(err, signal);
  }

  if (!res.ok) throw await failureFrom(res);

  let data;
  try {
    data = await res.json();
  } catch (err) {
    rethrowNetwork(err, signal);
  }
  if (data?.error) throw new OpenRouterError(data.error.message || 'OpenRouter returned an error.', 'PROVIDER');

  const message = data?.choices?.[0]?.message;
  const content = Array.isArray(message?.content)
    ? message.content.map(p => p?.text || '').join('')
    : message?.content;
  if (content) return content;
  // Some providers file the whole answer under the model's thinking.
  if (message?.reasoning) return message.reasoning;
  throw new OpenRouterError('The model returned an empty answer. Try again or pick another model.', 'EMPTY');
}

/**
 * The text-output models OpenRouter offers, cached for a while. The list is
 * public, so this needs no key.
 *
 * @param {{ force?: boolean }} [opts]
 * @returns {Promise<{ id: string, name: string, free: boolean, prompt: number|null, completion: number|null }[]>}
 */
export async function listModels({ force = false } = {}) {
  if (!force) {
    const cached = await readModelCache();
    if (cached) return cached;
  }

  let res;
  try {
    res = await fetch(`${API}/models`, { ...BASE_INIT, signal: withTimeout() });
  } catch (err) {
    rethrowNetwork(err);
  }
  if (!res.ok) throw await failureFrom(res);

  const data = await res.json();
  const models = [];
  for (const m of Array.isArray(data?.data) ? data.data : []) {
    const id = typeof m?.id === 'string' ? m.id : '';
    // Batch variants answer asynchronously — no use for an interactive reply.
    if (!id || id.endsWith(':batch') || sanitizeModel(id) !== id) continue;
    const outputs = m.architecture?.output_modalities;
    if (Array.isArray(outputs) && !outputs.includes('text')) continue;
    const prompt = perMillion(m.pricing?.prompt);
    const completion = perMillion(m.pricing?.completion);
    models.push({
      id,
      name: typeof m.name === 'string' ? m.name.slice(0, 120) : id,
      free: prompt === 0 && completion === 0,
      prompt,
      completion,
    });
  }
  models.sort((a, b) => a.name.localeCompare(b.name));

  try {
    await chrome.storage.local.set({ [MODEL_CACHE_KEY]: { at: Date.now(), models } });
  } catch { /* caching is optional */ }
  return models;
}

/**
 * OpenRouter prices are USD per token, as strings. Returns USD per million
 * tokens, or null when there is no fixed price (the auto router reports -1).
 * @param {unknown} raw
 */
function perMillion(raw) {
  const n = Number(raw);
  if (raw === undefined || raw === null || raw === '' || !Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 1e6 * 10000) / 10000;
}

async function readModelCache() {
  try {
    const { [MODEL_CACHE_KEY]: entry } = await chrome.storage.local.get(MODEL_CACHE_KEY);
    if (entry && Date.now() - entry.at < MODEL_CACHE_TTL_MS && Array.isArray(entry.models)) return entry.models;
  } catch { /* no cache */ }
  return null;
}
