import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeFetch, installKeyStore, installChrome, uninstallAll, TEST_KEY } from './helpers/fakeOpenRouter.js';

/** Fresh module state per test — the module holds the session in a closure. */
async function loadModule() {
  return import(`../src/worker/ai/promptSession.js?t=${Math.random()}`);
}

test.beforeEach(async () => {
  installChrome();
  await installKeyStore();
});
test.afterEach(uninstallAll);

const completions = (calls) => calls.filter(c => c.url.endsWith('/chat/completions'));

test('each generate starts from a clean history', async () => {
  const calls = installFakeFetch();
  const { promptForReplies } = await loadModule();

  await promptForReplies('SECRET FROM CHAT A', { model: 'x/y', replyCount: 1 });
  await promptForReplies('chat B', { model: 'x/y', replyCount: 1 });

  const second = completions(calls)[1].body;
  assert.equal(second.messages.length, 2, 'system + this chat only');
  assert.ok(!JSON.stringify(second.messages).includes('SECRET FROM CHAT A'));
});

test('generate parses the structured answer', async () => {
  installFakeFetch();
  const { promptForReplies } = await loadModule();
  const result = await promptForReplies('chat', { model: 'x/y', replyCount: 3 });
  assert.deepEqual(result, { needsReply: true, reason: 'r', summary: 's', replies: ['reply'] });
});

test('fenced or prose-wrapped JSON still parses', async () => {
  installFakeFetch({ reply: () => 'Sure!\n```json\n{"needsReply":false,"reason":"x","summary":"y","replies":["a","b"]}\n```' });
  const { promptForReplies } = await loadModule();
  const result = await promptForReplies('chat', { model: 'x/y', replyCount: 1 });
  assert.equal(result.needsReply, false);
  assert.deepEqual(result.replies, ['a'], 'capped at replyCount');
});

test('one bad answer is retried without bothering the user', async () => {
  const good = JSON.stringify({ needsReply: true, reason: 'r', summary: 's', replies: ['hi'] });
  for (const bad of ['', 'Sorry!', '{"needsReply":true,"replies":[]}']) {
    let n = 0;
    const calls = installFakeFetch({ reply: () => (n++ === 0 ? bad : good) });
    const { promptForReplies } = await loadModule();
    assert.deepEqual((await promptForReplies('chat', { model: 'x/y', replyCount: 1 })).replies, ['hi'], bad);
    assert.equal(completions(calls).length, 2);
  }
});

test('a failing provider is retried, a rejected key is not', async () => {
  for (const [code, expected] of [[503, 2], [401, 1]]) {
    const calls = installFakeFetch({ status: () => code });
    const { promptForReplies } = await loadModule();
    await assert.rejects(promptForReplies('chat', { model: 'x/y' }));
    assert.equal(completions(calls).length, expected, String(code));
  }
});

test('thinking printed before the answer is ignored', async () => {
  installFakeFetch({ reply: () => '<think>maybe {this}?</think>{"needsReply":true,"replies":["hi"]}' });
  const { promptForReplies } = await loadModule();
  assert.deepEqual((await promptForReplies('chat', { model: 'x/y', replyCount: 1 })).replies, ['hi']);
});

test('an unreadable answer is an error, not "reply needed"', async () => {
  installFakeFetch({ reply: () => 'I cannot help with that.' });
  const { promptForReplies, hasSession } = await loadModule();
  await assert.rejects(promptForReplies('chat', { model: 'x/y' }), /could not be read/);
  assert.equal(hasSession(), false);
});

test('generate more continues the same conversation', async () => {
  const calls = installFakeFetch();
  const { promptForReplies, promptForMoreReplies } = await loadModule();

  await promptForReplies('the chat', { model: 'x/y', replyCount: 1 });
  const more = await promptForMoreReplies('Give 1 more. Output only a JSON array of 1 string.', {}, 1);

  assert.deepEqual(more, ['more']);
  const body = completions(calls)[1].body;
  assert.equal(body.messages.length, 4, 'system, chat, first answer, follow-up');
  assert.equal(body.model, 'x/y');
});

test('generate more without a session throws so the caller rebuilds', async () => {
  installFakeFetch();
  const { promptForMoreReplies } = await loadModule();
  await assert.rejects(promptForMoreReplies('more', {}, 1), /No active session/);
});

test('the key goes only in the Authorization header, with no cookies or referrer', async () => {
  const calls = installFakeFetch();
  const { promptForReplies } = await loadModule();
  await promptForReplies('chat', { model: 'x/y', replyCount: 1 });

  const { url, init } = completions(calls)[0];
  assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(init.headers.Authorization, `Bearer ${TEST_KEY}`);
  assert.ok(!init.body.includes(TEST_KEY));
  assert.equal(init.credentials, 'omit');
  assert.equal(init.referrerPolicy, 'no-referrer');
});

test('a rejected key surfaces as a readable error that does not echo the key', async () => {
  installFakeFetch({ status: () => 401 });
  const { promptForReplies } = await loadModule();
  await assert.rejects(promptForReplies('chat', { model: 'x/y' }), (err) => {
    assert.equal(err.code, 'BAD_KEY');
    assert.ok(!err.message.includes(TEST_KEY));
    return true;
  });
});

test('without a key nothing is sent', async () => {
  const calls = installFakeFetch();
  await installKeyStore({ withKey: false });
  const { promptForReplies } = await loadModule();
  await assert.rejects(promptForReplies('chat', { model: 'x/y' }), (err) => err.code === 'NO_KEY');
  assert.equal(calls.length, 0);
});

test('a provider that refuses structured output is retried without it', async () => {
  const refuses = (url, init) => (init.body && JSON.parse(init.body).response_format ? 400 : 200);
  const calls = installFakeFetch({ status: refuses });
  const { promptForReplies } = await loadModule();
  const result = await promptForReplies('chat', { model: 'x/y', replyCount: 1 });

  assert.deepEqual(result.replies, ['reply']);
  const sent = completions(calls);
  assert.ok(sent[0].body.response_format);
  assert.equal(sent.at(-1).body.response_format, undefined);
});

test('thinking is off, except for models that insist on it', async () => {
  const insists = (url, init) => (init.body && JSON.parse(init.body).reasoning.enabled === false ? 400 : 200);
  const calls = installFakeFetch({ status: insists });
  const { promptForReplies } = await loadModule();
  await promptForReplies('chat', { model: 'x/thinker', replyCount: 1 });
  await promptForReplies('chat', { model: 'x/thinker', replyCount: 1 });

  const sent = completions(calls).map(c => c.body);
  assert.deepEqual(sent.map(b => b.reasoning), [{ enabled: false }, { effort: 'low' }, { effort: 'low' }], 'remembered');
  assert.ok(sent.every(b => b.response_format), 'structured output is kept');
});

test('an answer that ran out of room gets more on the second try', async () => {
  let n = 0;
  const good = JSON.stringify({ needsReply: true, replies: ['hi'] });
  const calls = installFakeFetch({ reply: () => (n++ === 0 ? null : good) });
  const { promptForReplies } = await loadModule();
  assert.deepEqual((await promptForReplies('chat', { model: 'x/y', replyCount: 1 })).replies, ['hi']);

  const [first, second] = completions(calls).map(c => c.body.max_tokens);
  assert.ok(second > first);
});
