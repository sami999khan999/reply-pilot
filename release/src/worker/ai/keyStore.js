/**
 * keyStore.js — Holds the OpenRouter API key. Service worker only.
 *
 * How the key is kept from leaking:
 *
 *  - It lives in the extension origin's IndexedDB, not chrome.storage. Content
 *    scripts can read chrome.storage.local/sync, but they run on the chat site's
 *    origin and cannot open the extension's IndexedDB at all.
 *  - At rest it is encrypted with AES-GCM under a non-extractable CryptoKey. The
 *    browser can use that key to decrypt, but no script can export its bytes,
 *    and the plaintext key never appears in the profile's storage files.
 *  - Only this module reads it, and only the worker imports this module. Nothing
 *    hands the key back out: callers outside the worker get `{ configured, hint }`
 *    where hint is the last four characters.
 *  - Clearing the key also throws away the wrapping key, so a copy of the old
 *    ciphertext is useless afterwards.
 */

const DB_NAME = 'reply-pilot-secrets';
const STORE = 'kv';
const WRAP_ID = 'wrap';
const KEY_ID = 'openrouter';

/** OpenRouter keys look like sk-or-v1-<64 hex>; allow some slack for format changes. */
const KEY_PATTERN = /^sk-or-[A-Za-z0-9_-]{20,200}$/;

/** In-memory copy for the worker's lifetime, so each generate skips a decrypt. */
let _cached = null;

// ── Storage backend ──────────────────────────────────────────────────────────
// IndexedDB in the browser. Tests swap in a Map via __setBackendForTests.

let _backend = null;

function idbBackend() {
  let dbPromise = null;
  const open = () => {
    dbPromise ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  };
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  };
  return {
    get: (id) => run('readonly', s => s.get(id)),
    put: (id, value) => run('readwrite', s => s.put(value, id)),
    delete: (id) => run('readwrite', s => s.delete(id)),
  };
}

function backend() {
  _backend ??= idbBackend();
  return _backend;
}

/** @internal */
export function __setBackendForTests(map) {
  _cached = null;
  _backend = map ? {
    get: async (id) => map.get(id),
    put: async (id, v) => { map.set(id, v); },
    delete: async (id) => { map.delete(id); },
  } : null;
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * @param {unknown} value
 * @returns {string|null} the trimmed key if it is shaped like an OpenRouter key
 */
export function normalizeApiKey(value) {
  if (typeof value !== 'string') return null;
  const key = value.trim();
  return KEY_PATTERN.test(key) ? key : null;
}

/**
 * Encrypts and stores the key, replacing any previous one.
 * @param {string} apiKey already validated by normalizeApiKey
 */
export async function saveApiKey(apiKey) {
  const key = normalizeApiKey(apiKey);
  if (!key) throw new Error('That does not look like an OpenRouter key.');

  // A fresh wrapping key per saved secret.
  const wrap = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrap, new TextEncoder().encode(key));

  await backend().put(WRAP_ID, wrap);
  await backend().put(KEY_ID, { iv, ciphertext, hint: key.slice(-4), savedAt: Date.now() });
  _cached = key;
}

/**
 * The plaintext key, for the worker's own requests to OpenRouter. Never return
 * this through a message response.
 * @returns {Promise<string|null>}
 */
export async function loadApiKey() {
  if (_cached) return _cached;

  const record = await backend().get(KEY_ID);
  const wrap = await backend().get(WRAP_ID);
  if (!record || !wrap) return null;

  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv }, wrap, record.ciphertext);
    _cached = new TextDecoder().decode(plain);
    return _cached;
  } catch {
    // Tampered or orphaned record: treat as absent rather than half-working.
    await clearApiKey();
    return null;
  }
}

/** Removes the key and its wrapping key. */
export async function clearApiKey() {
  _cached = null;
  await backend().delete(KEY_ID);
  await backend().delete(WRAP_ID);
}

/**
 * Safe to show anywhere: whether a key is set, and its last four characters.
 * @returns {Promise<{ configured: boolean, hint: string }>}
 */
export async function getKeyStatus() {
  const record = await backend().get(KEY_ID);
  return record ? { configured: true, hint: String(record.hint || '') } : { configured: false, hint: '' };
}

/**
 * Removes anything that looks like an API key from text that may leave the
 * worker (error messages, mostly).
 * @param {unknown} text
 */
export function redactSecrets(text) {
  return String(text ?? '').replace(/sk-or-[A-Za-z0-9_-]+/g, '[redacted]');
}
