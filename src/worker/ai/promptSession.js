/**
 * promptSession.js — Conversation state for one chat's drafts, on OpenRouter.
 *
 * A session's lifetime is one conversation. Each GENERATE starts a clean
 * message history (system prompt + this chat), so one chat can never answer
 * with another in context. The history is kept only for the "generate more"
 * follow-ups, which want the model to remember what it already suggested.
 */

import { SYSTEM_PROMPT, buildResponseSchema } from './prompts.js';
import { chatCompletion, isTransient, OpenRouterError, MAX_TOKENS_RETRY } from './openrouter.js';
import { readAnswer, readMoreReplies } from './answer.js';

/**
 * The current conversation: the model and the message turns so far.
 * @type {{ model: string, messages: { role: string, content: string }[] }|null}
 */
let _session = null;

/** Rebuild rather than keep growing a follow-up history past this many characters. */
const MAX_HISTORY_CHARS = 120_000;

/** Pause before the second try, so a rate limit has a chance to clear. */
const RETRY_DELAY_MS = 1500;

/** @returns {boolean} whether a follow-up-able session is held. */
export function hasSession() {
  return _session !== null;
}

/**
 * Prompts for a fresh set of replies on a new session. Tries twice: free models
 * in particular fail or answer in the wrong shape now and then.
 *
 * @param {string} payload
 * @param {{ model: string, replyCount?: number, forceReply?: boolean, signal?: AbortSignal }} opts
 * @returns {Promise<{ needsReply: boolean, reason: string, summary: string, replies: string[] }>}
 */
export async function promptForReplies(payload, opts) {
  try {
    return await askForReplies(payload, opts);
  } catch (err) {
    if (!isTransient(err)) throw err;
    if (err.code === 'RATE_LIMITED') await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
    return askForReplies(payload, { ...opts, maxTokens: MAX_TOKENS_RETRY });
  }
}

async function askForReplies(payload, opts) {
  destroySession();

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: payload },
  ];
  const raw = await chatCompletion({
    model: opts.model,
    messages,
    schema: buildResponseSchema(opts.replyCount ?? 3, opts.forceReply),
    maxTokens: opts.maxTokens,
    signal: opts.signal,
  });

  const parsed = readAnswer(raw, opts.replyCount ?? 3);
  const replies = parsed?.replies ?? [];
  // No verdict at all: replies say one is needed, and their absence says nothing.
  const needsReply = parsed?.needsReply ?? (replies.length > 0 ? true : null);
  // Drafts may only be missing when none are needed and none were asked for.
  if (!parsed || needsReply === null || (replies.length === 0 && (needsReply || opts.forceReply))) {
    throw new OpenRouterError('The model sent back an answer that could not be read. Try again, or pick another model.', 'UNREADABLE');
  }

  _session = { model: opts.model, messages: [...messages, { role: 'assistant', content: raw }] };
  return {
    needsReply,
    reason: parsed.reason,
    summary: parsed.summary,
    replies,
  };
}

/**
 * A "generate more" turn on the held session. Throws when there is nothing to
 * continue or the history has grown too long; the caller then rebuilds.
 *
 * @param {string} morePrompt
 * @param {object} moreSchema
 * @param {number} [replyCount]
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<string[]>}
 */
export async function promptForMoreReplies(morePrompt, moreSchema, replyCount = 3, opts = {}) {
  if (!_session) throw new Error('No active session');

  const size = _session.messages.reduce((n, m) => n + m.content.length, 0);
  if (size > MAX_HISTORY_CHARS) {
    destroySession();
    throw new Error('Session context is full');
  }

  const session = _session;
  const messages = [...session.messages, { role: 'user', content: morePrompt }];
  const raw = await chatCompletion({ model: session.model, messages, schema: moreSchema, signal: opts.signal });

  // Only extend the history the turn was sent on; a newer generate may have
  // replaced the session while this one was in flight.
  if (_session === session) session.messages = [...messages, { role: 'assistant', content: raw }];

  return readMoreReplies(raw, replyCount);
}

/** Drops the conversation. */
export function destroySession() {
  _session = null;
}

/** Same as destroySession; kept for the worker's RESET_SESSION. */
export function resetSession() {
  destroySession();
}
