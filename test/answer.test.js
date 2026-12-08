import test from 'node:test';
import assert from 'node:assert/strict';
import { readAnswer, readMoreReplies, readReplies, cleanReply, extractJSON } from '../src/worker/ai/answer.js';

const J = (o) => JSON.stringify(o);
const base = { needsReply: true, reason: 'r', summary: 's' };

// Every shape below is one a model on OpenRouter has been seen to send back.
// Each of them used to fail Generate outright, after paying for a retry.

test('a string verdict is read as the boolean it names', () => {
  assert.equal(readAnswer(J({ ...base, needsReply: 'false', replies: [] }), 3).needsReply, false);
  assert.equal(readAnswer(J({ ...base, needsReply: 'true', replies: ['a'] }), 3).needsReply, true);
});

test('a snake_case verdict is read', () => {
  assert.equal(readAnswer(J({ needs_reply: false, reason: 'r', summary: 's', replies: [] }), 3).needsReply, false);
});

test('a missing verdict is null, not a guess', () => {
  assert.equal(readAnswer(J({ reason: 'r', replies: ['a'] }), 3).needsReply, null);
});

test('replies given as objects are read by their text', () => {
  const answer = readAnswer(J({ ...base, replies: [{ text: 'yes I am' }, { reply: 'running late' }, { tone: 'casual', text: 'yep' }] }), 3);
  assert.deepEqual(answer.replies, ['yes I am', 'running late', 'yep']);
});

test('a single reply given as a string is a list of one', () => {
  assert.deepEqual(readAnswer(J({ ...base, replies: 'yes coming' }), 3).replies, ['yes coming']);
});

test('an answer wrapped in another object is found', () => {
  assert.deepEqual(readAnswer(J({ response: { ...base, replies: ['a'] } }), 3).replies, ['a']);
});

test('braces in prose after the answer do not break it', () => {
  const raw = J({ ...base, replies: ['a'] }) + '\nLet me know if you need {anything} else.';
  assert.deepEqual(readAnswer(raw, 3).replies, ['a']);
});

test('braces inside a reply do not end the answer early', () => {
  const raw = 'Here: ' + J({ ...base, replies: ['use {name} here', 'b'] }) + ' done';
  assert.deepEqual(readAnswer(raw, 3).replies, ['use {name} here', 'b']);
});

test('a trailing comma is forgiven', () => {
  assert.deepEqual(readAnswer('{"needsReply": true, "reason": "r", "summary": "s", "replies": ["a", "b",]}', 3).replies, ['a', 'b']);
});

test('fences, thinking and chatter around the answer are ignored', () => {
  const raw = '<think>maybe {"replies":["draft"]}</think>Sure!\n```json\n' + J({ ...base, replies: ['final'] }) + '\n```';
  assert.deepEqual(readAnswer(raw, 3).replies, ['final']);
});

test('prose with no answer in it is unreadable', () => {
  assert.equal(readAnswer('I am sorry, I cannot help with that.', 3), null);
  assert.equal(readAnswer('', 3), null);
  assert.equal(readAnswer('{"unrelated": 1}', 3), null);
});

test('a bare array is taken as the replies', () => {
  assert.deepEqual(readAnswer(J(['a', 'b']), 3), { needsReply: null, reason: '', summary: '', replies: ['a', 'b'] });
});

test('labels models put on replies are not typed into the chat', () => {
  assert.equal(cleanReply('[Me]: yes coming'), 'yes coming');
  assert.equal(cleanReply('Me: on my way'), 'on my way');
  assert.equal(cleanReply('"sure thing"'), 'sure thing');
  assert.equal(cleanReply('Reply 2: ok'), 'ok');
  assert.equal(cleanReply('Option 1 (casual): nah'), 'nah');
  assert.equal(cleanReply('2. definitely'), 'definitely');
  assert.equal(cleanReply('**Casual**: yep'), 'yep');
});

test('ordinary replies are left alone', () => {
  for (const text of ['ok', 'I said "maybe" earlier', '5pm works', "I'm in", 'Me and Rafi are coming', '"Fine" she said']) {
    assert.equal(cleanReply(text), text);
  }
});

test('replies that say the same thing appear once, up to the limit', () => {
  assert.deepEqual(readReplies(['yes', 'Yes', 'yes ', 'Yes!', 'no', 'maybe', 'later'], 3), ['yes', 'no', 'maybe']);
});

test('generate-more answers are read bare or wrapped', () => {
  assert.deepEqual(readMoreReplies(J(['a', 'b']), 3), ['a', 'b']);
  assert.deepEqual(readMoreReplies('More: {"replies": ["sure", "1. definitely"]}', 3), ['sure', 'definitely']);
  assert.deepEqual(readMoreReplies('nothing useful', 3), []);
});

test('extractJSON returns undefined rather than throwing on junk', () => {
  assert.equal(extractJSON('{{{'), undefined);
  assert.equal(extractJSON(undefined), undefined);
});
