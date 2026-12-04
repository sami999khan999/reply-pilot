import test from 'node:test';
import assert from 'node:assert/strict';
import {
  __setBackendForTests, saveApiKey, loadApiKey, clearApiKey, getKeyStatus, normalizeApiKey, redactSecrets,
} from '../src/worker/ai/keyStore.js';

const KEY = 'sk-or-v1-' + '0123456789abcdef'.repeat(4);

test.afterEach(() => __setBackendForTests(null));

test('the key is stored encrypted, never in plaintext', async () => {
  const map = new Map();
  __setBackendForTests(map);
  await saveApiKey(KEY);

  const record = map.get('openrouter');
  const bytes = Buffer.from(record.ciphertext).toString('latin1');
  assert.ok(!bytes.includes(KEY));
  assert.ok(!JSON.stringify([...map.keys()]).includes(KEY));
  assert.equal(record.hint, 'cdef');

  const wrap = map.get('wrap');
  assert.equal(wrap.extractable, false, 'the wrapping key cannot be exported');
  await assert.rejects(crypto.subtle.exportKey('raw', wrap));
});

test('a saved key decrypts after the in-memory copy is gone', async () => {
  const map = new Map();
  __setBackendForTests(map);
  await saveApiKey(KEY);

  __setBackendForTests(map); // drops the cache, keeps storage
  assert.equal(await loadApiKey(), KEY);
});

test('clearing removes the key and its wrapping key', async () => {
  const map = new Map();
  __setBackendForTests(map);
  await saveApiKey(KEY);
  await clearApiKey();

  assert.equal(map.size, 0);
  assert.equal(await loadApiKey(), null);
  assert.deepEqual(await getKeyStatus(), { configured: false, hint: '' });
});

test('a tampered record reads as absent', async () => {
  const map = new Map();
  __setBackendForTests(map);
  await saveApiKey(KEY);
  const record = map.get('openrouter');
  new Uint8Array(record.ciphertext)[0] ^= 0xff;

  __setBackendForTests(map);
  assert.equal(await loadApiKey(), null);
});

test('only OpenRouter-shaped keys are accepted', () => {
  assert.equal(normalizeApiKey(`  ${KEY}\n`), KEY);
  for (const bad of ['', 'sk-proj-abc', 'sk-or-v1-x', `${KEY} extra`, null, 1]) {
    assert.equal(normalizeApiKey(bad), null, String(bad));
  }
});

test('secrets are redacted from text', () => {
  assert.equal(redactSecrets(`bad key ${KEY} here`), 'bad key [redacted] here');
});
