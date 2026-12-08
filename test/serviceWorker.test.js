import test from 'node:test';
import assert from 'node:assert/strict';

import { installFakeFetch, installKeyStore, installChrome, uninstallAll, TEST_KEY } from './helpers/fakeOpenRouter.js';

const POPUP = { id: 'ext-id', url: 'chrome-extension://ext-id/src/popup/popup.html' };
const CONTENT = { id: 'ext-id', url: 'https://web.whatsapp.com/', tab: { id: 1 } };

/**
 * Drives the worker's message router through the same surface the content
 * script uses, with OpenRouter faked behind fetch.
 */
async function loadWorker({ withKey = true, fetchOpts } = {}) {
  const { listeners } = installChrome();
  await installKeyStore({ withKey });
  const calls = installFakeFetch(fetchOpts);

  await import(`../src/worker/service-worker.js?t=${Math.random()}`);
  const listener = listeners[0];

  /** @returns {Promise<any>} the worker's response */
  const send = (type, payload, sender = CONTENT) =>
    new Promise((resolve) => listener({ type, payload }, sender, resolve));

  // The AI layer is a singleton shared across imports, so clear whatever the
  // previous test left warm.
  await send('RESET_SESSION', {});
  calls.length = 0;

  const completions = () => calls.filter(c => c.url.endsWith('/chat/completions'));
  return { send, calls, completions };
}

test.afterEach(uninstallAll);

const conversation = {
  messages: [
    { id: '1', sender: 'Rafi', isMe: false, text: 'are we still on for four?', ts: 1000, isGroup: false, mentionsMe: false },
  ],
  conversationType: 'direct',
  myName: 'Sami',
};

test('an unknown message type is reported, not thrown', async () => {
  const { send } = await loadWorker();
  const response = await send('NOPE', {});
  assert.equal(response.ok, false);
  assert.match(response.error, /Unknown message type/);
});

test('generate returns replies and a context handle', async () => {
  const { send } = await loadWorker();
  const response = await send('GENERATE', { requestId: 'r1', ...conversation, replyCount: 1 });

  assert.equal(response.ok, true);
  assert.equal(response.contextId, 'r1');
  assert.deepEqual(response.replies, ['reply']);
  assert.equal(typeof response.confidence, 'string', 'the heuristic confidence comes back too');
});

test('no reply needed comes back without drafts, and with a reason that agrees', async () => {
  const reply = () => JSON.stringify({ needsReply: false, reason: '', summary: 's', replies: ['stray'] });
  const { send } = await loadWorker({ fetchOpts: { reply } });
  const response = await send('GENERATE', { requestId: 'r1', ...conversation, replyCount: 1 });

  assert.equal(response.needsReply, false);
  assert.deepEqual(response.replies, []);
  assert.equal(response.reason, 'Nothing is waiting on an answer from you.');
});

test('draft anyway asks the model for replies and keeps them', async () => {
  const reply = () => JSON.stringify({ needsReply: false, reason: '', summary: 's', replies: ['draft'] });
  const { send, completions } = await loadWorker({ fetchOpts: { reply } });
  const response = await send('GENERATE', { requestId: 'r1', ...conversation, replyCount: 1, forceReply: true });

  assert.equal(response.needsReply, true);
  assert.deepEqual(response.replies, ['draft']);
  assert.match(completions()[0].body.messages[1].content, /I want to send a message now/);
  assert.equal(completions()[0].body.response_format.json_schema.schema.properties.replies.minItems, 1);
});

test('my name is taken from my own messages when the app does not show it', async () => {
  const { send, completions } = await loadWorker();
  const mine = { id: '0', sender: 'Sami', isMe: true, text: 'hi', ts: 1, isGroup: false, mentionsMe: false };
  await send('GENERATE', { requestId: 'r1', ...conversation, myName: 'Me', messages: [mine, ...conversation.messages], replyCount: 1 });
  assert.match(completions()[0].body.messages[1].content, /MY NAME: Sami/);
});

test('a direct chat is not steered toward one older message', async () => {
  const { send, completions } = await loadWorker();
  await send('GENERATE', { requestId: 'r1', ...conversation, replyCount: 1 });
  assert.doesNotMatch(completions()[0].body.messages[1].content, /MESSAGE TO RESPOND TO|HOW OTHERS/);
});

test('generate more continues under the handle it was given', async () => {
  const { send } = await loadWorker();
  await send('GENERATE', { requestId: 'r1', ...conversation, replyCount: 1 });

  const more = await send('GENERATE_MORE', { requestId: 'r2', contextId: 'r1', replyCount: 1 });
  assert.equal(more.ok, true);
  assert.deepEqual(more.replies, ['more'], 'answered by the follow-up turn, not a rebuild');
});

test('generate more without any context asks the caller to resend', async () => {
  const { send } = await loadWorker();
  const more = await send('GENERATE_MORE', { requestId: 'r1', contextId: 'gone', replyCount: 1 });

  assert.equal(more.ok, false);
  assert.equal(more.code, 'CONTEXT_LOST');
});

test('a cold rebuild hands back a fresh handle, so the next one is warm', async () => {
  // Without this the worker retained nothing after a restart, and *every*
  // subsequent "generate more" resent the whole conversation.
  const { send } = await loadWorker();

  const rebuilt = await send('GENERATE_MORE', {
    requestId: 'r9', contextId: 'stale', replyCount: 1, context: conversation,
  });
  assert.equal(rebuilt.ok, true);
  assert.equal(rebuilt.contextId, 'r9', 'the rebuilt conversation is retained under a handle');

  const next = await send('GENERATE_MORE', { requestId: 'r10', contextId: 'r9', replyCount: 1 });
  assert.equal(next.ok, true, 'and the handle works without resending anything');
});

test('aborting an unknown request is harmless', async () => {
  const { send } = await loadWorker();
  assert.deepEqual(await send('ABORT', { requestId: 'never-existed' }), { ok: true });
});

test('availability reports whether a key is configured', async () => {
  const withKey = await loadWorker();
  assert.deepEqual(await withKey.send('CHECK_AVAILABILITY', {}), { ok: true, configured: true });
  uninstallAll();

  const without = await loadWorker({ withKey: false });
  assert.deepEqual(await without.send('CHECK_AVAILABILITY', {}), { ok: true, configured: false });
});

test('each generate sends only its own conversation', async () => {
  const { send, completions } = await loadWorker();
  await send('GENERATE', { requestId: 'a', ...conversation, replyCount: 1 });
  await send('GENERATE', { requestId: 'b', ...conversation, replyCount: 1 });

  assert.equal(completions().length, 2);
  for (const c of completions()) assert.equal(c.body.messages.length, 2);
});

test('generate uses the model the panel sent, else the stored one', async () => {
  const { send, completions } = await loadWorker();
  await send('GENERATE', { requestId: 'a', ...conversation, replyCount: 1, model: 'openai/gpt-6.2-sol' });
  await send('GENERATE', { requestId: 'b', ...conversation, replyCount: 1 });

  assert.equal(completions()[0].body.model, 'openai/gpt-6.2-sol');
  assert.equal(completions()[1].body.model, 'anthropic/claude-haiku-5.5', 'the default');
});

test('generate more keeps using the conversation\'s model', async () => {
  const { send, completions } = await loadWorker();
  await send('GENERATE', { requestId: 'r1', ...conversation, replyCount: 1, model: 'x/chosen' });
  await send('GENERATE_MORE', { requestId: 'r2', contextId: 'r1', replyCount: 1 });
  assert.equal(completions()[1].body.model, 'x/chosen');
});

test('the generate response does not leak internal fields', async () => {
  const { send } = await loadWorker();
  const response = await send('GENERATE', { requestId: 'r1', ...conversation, replyCount: 1 });
  assert.equal(response.model, undefined);
});

// ── Key management ───────────────────────────────────────────────────────────

test('content scripts cannot manage the key', async () => {
  const { send } = await loadWorker();
  for (const type of ['KEY_STATUS', 'SET_API_KEY', 'CLEAR_API_KEY']) {
    const response = await send(type, { apiKey: 'sk-or-v1-' + 'b'.repeat(64) }, CONTENT);
    assert.equal(response.ok, false, type);
    assert.equal(response.error, 'Not allowed.');
  }
  // Still configured with the original key.
  assert.deepEqual(await send('KEY_STATUS', {}, POPUP), { ok: true, configured: true, hint: 'aaaa' });
});

test('the popup is trusted even when it is opened in a tab', async () => {
  const { send } = await loadWorker();
  const inTab = { ...POPUP, tab: { id: 7 }, origin: 'chrome-extension://ext-id' };
  assert.deepEqual(await send('KEY_STATUS', {}, inTab), { ok: true, configured: true, hint: 'aaaa' });
});

test('a sender claiming the popup URL from another origin is refused', async () => {
  const { send } = await loadWorker();
  const spoof = { ...POPUP, origin: 'https://web.whatsapp.com' };
  assert.equal((await send('CLEAR_API_KEY', {}, spoof)).ok, false);
});

test('pages from other extensions or origins are refused too', async () => {
  const { send } = await loadWorker();
  const other = { id: 'someone-else', url: 'chrome-extension://someone-else/src/popup/popup.html' };
  assert.equal((await send('CLEAR_API_KEY', {}, other)).ok, false);
  assert.equal((await send('CLEAR_API_KEY', {}, { id: 'ext-id' })).ok, false, 'no url, no trust');
});

test('the popup can set, inspect and clear the key, and never gets it back', async () => {
  const { send, calls } = await loadWorker({ withKey: false });
  const newKey = 'sk-or-v1-' + '1234567890abcdef'.repeat(4);

  const saved = await send('SET_API_KEY', { apiKey: `  ${newKey}  ` }, POPUP);
  assert.deepEqual(saved, { ok: true, configured: true, hint: 'cdef' });
  assert.ok(!JSON.stringify(saved).includes(newKey));

  const verify = calls.find(c => c.url === 'https://openrouter.ai/api/v1/key');
  assert.equal(verify.init.headers.Authorization, `Bearer ${newKey}`, 'verified before saving');

  const status = await send('KEY_STATUS', {}, POPUP);
  assert.ok(!JSON.stringify(status).includes(newKey));

  assert.deepEqual(await send('CLEAR_API_KEY', {}, POPUP), { ok: true, configured: false, hint: '' });
  assert.deepEqual(await send('CHECK_AVAILABILITY', {}), { ok: true, configured: false });
});

test('a key OpenRouter rejects is not saved', async () => {
  const { send } = await loadWorker({ withKey: false, fetchOpts: { status: (url) => (url.endsWith('/key') ? 401 : 200) } });
  const response = await send('SET_API_KEY', { apiKey: TEST_KEY }, POPUP);
  assert.equal(response.ok, false);
  assert.equal(response.code, 'BAD_KEY');
  assert.ok(!response.error.includes(TEST_KEY));
  assert.deepEqual(await send('KEY_STATUS', {}, POPUP), { ok: true, configured: false, hint: '' });
});

test('malformed keys are refused without a network call', async () => {
  const { send, calls } = await loadWorker({ withKey: false });
  for (const apiKey of ['', 'hello', 'sk-proj-123', 'sk-or-v1-short', null, 42]) {
    assert.equal((await send('SET_API_KEY', { apiKey }, POPUP)).ok, false, String(apiKey));
  }
  assert.equal(calls.length, 0);
});

test('the model list keeps text models and drops batch variants', async () => {
  const { send } = await loadWorker();
  const { ok, models } = await send('LIST_MODELS', {});
  assert.equal(ok, true);
  assert.deepEqual(models.map(m => m.id), ['anthropic/claude-haiku-5.5', 'free/llm:free']);
  assert.equal(models.find(m => m.id === 'free/llm:free').free, true);
  const haiku = models.find(m => m.id === 'anthropic/claude-haiku-5.5');
  assert.equal(haiku.prompt, 1, 'USD per token becomes USD per million tokens');
  assert.equal(haiku.completion, 5);
});

test('a stale handle never continues another conversation\'s session', async () => {
  // A warm session belongs to one chat. Continuing it for a different one would
  // answer with the wrong conversation in context.
  const { send } = await loadWorker();
  await send('GENERATE', { requestId: 'chat-a', ...conversation, replyCount: 1 });

  const wrongChat = await send('GENERATE_MORE', {
    requestId: 'r2', contextId: 'chat-b', replyCount: 1,
  });

  assert.equal(wrongChat.ok, false);
  assert.equal(wrongChat.code, 'CONTEXT_LOST', 'the caller is asked to resend rather than served chat A');
});

test('generate more never hands back a reply already shown', async () => {
  let n = 0;
  const answers = [
    JSON.stringify({ needsReply: true, reason: 'r', summary: 's', replies: ['yes coming', 'on my way'] }),
    JSON.stringify(['Yes, coming!', 'on my way', 'count me in']),
  ];
  const { send } = await loadWorker({ fetchOpts: { reply: () => answers[Math.min(n++, 1)] } });
  const first = await send('GENERATE', { requestId: 'r1', ...conversation, replyCount: 3 });
  const more = await send('GENERATE_MORE', { requestId: 'r2', contextId: first.contextId, replyCount: 3, previousReplies: first.replies });
  assert.deepEqual(more.replies, ['count me in']);
});
