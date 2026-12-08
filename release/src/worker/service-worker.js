/**
 * service-worker.js — Message router between content script, popup and AI layer.
 *
 * Messages from the content script (and popup):
 *   { type: 'CHECK_AVAILABILITY' }
 *   { type: 'LIST_MODELS',   payload: { force? } }
 *   { type: 'GENERATE',      payload: { requestId, messages, conversationType, myName, replyCount, referenceNote, model } }
 *   { type: 'GENERATE_MORE', payload: { requestId, contextId, replyCount, referenceNote, previousReplies, context? } }
 *   { type: 'ABORT',         payload: { requestId } }
 *   { type: 'RESET_SESSION' }
 *
 * Key management, accepted from the extension's popup only:
 *   { type: 'KEY_STATUS' }                     → { configured, hint }
 *   { type: 'SET_API_KEY', payload: { apiKey } } → verified with OpenRouter, then stored
 *   { type: 'CLEAR_API_KEY' }
 *
 * No response ever carries the key itself.
 */

import { promptForReplies, promptForMoreReplies, resetSession, hasSession } from './ai/promptSession.js';
import { summarizeHistory } from './ai/summarizer.js';
import { splitBudget, formatRawMessages, capSummary } from './ai/budget.js';
import { buildPayload, buildMorePrompt, buildMoreSchema } from './ai/prompts.js';
import { replyKey } from './ai/answer.js';
import { getKeyStatus, saveApiKey, clearApiKey, normalizeApiKey, redactSecrets } from './ai/keyStore.js';
import { verifyApiKey, listModels } from './ai/openrouter.js';
import { getSettings, sanitizeModel } from '../shared/settings.js';
import { classify } from './logic/classifier.js';
import { findRoot } from './logic/rootFinder.js';

/** Returned when "Generate more" refers to context the worker no longer holds. */
const CONTEXT_LOST = 'CONTEXT_LOST';

// ── Keep-alive (MV3 workaround) ───────────────────────────────────────────────
// Reference-counted: two overlapping generations must not leave the interval
// running after the first one finishes.

let _keepAliveInterval = null;
let _keepAliveRefs = 0;

function startKeepAlive() {
  if (_keepAliveRefs++ > 0) return;
  _keepAliveInterval = setInterval(() => {
    chrome.runtime.getPlatformInfo(() => { /* noop — keeps SW alive */ });
  }, 20000);
}

function stopKeepAlive() {
  if (_keepAliveRefs > 0) _keepAliveRefs--;
  if (_keepAliveRefs > 0 || _keepAliveInterval === null) return;
  clearInterval(_keepAliveInterval);
  _keepAliveInterval = null;
}

// ── In-flight requests and retained context ───────────────────────────────────

/** @type {Map<string, AbortController>} keyed by the content script's requestId */
const _inFlight = new Map();

/**
 * The last generate's inputs, so "Generate more" can rebuild without the content
 * script re-sending the whole conversation. Only the most recent is kept: the
 * worker can be torn down at any moment anyway, and the content script keeps its
 * own copy as the fallback.
 * @type {{ id: string, messages: object[], conversationType: string, myName: string, model: string }|null}
 */
let _context = null;

// ── Message handler ───────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse).catch(err => {
    if (isAbort(err)) {
      sendResponse({ ok: false, aborted: true });
      return;
    }
    const error = redactSecrets(err?.message || String(err));
    console.error('[ReplyPilot SW] Error:', error);
    sendResponse({ ok: false, error, code: err?.code });
  });
  return true; // keep channel open for async response
});

/** Message types only the extension's own popup may send. */
const POPUP_ONLY = new Set(['KEY_STATUS', 'SET_API_KEY', 'CLEAR_API_KEY']);

/**
 * True for the extension's popup page. The browser sets `sender.url` to the
 * document that sent the message: for a content script that is the chat page,
 * which it cannot forge, so a compromised chat page cannot replace, remove or
 * probe the key. (`sender.tab` is no signal either way — the popup has one
 * when it is opened in a tab.)
 *
 * @param {chrome.runtime.MessageSender} sender
 */
function isPopup(sender) {
  const origin = chrome.runtime.getURL('').replace(/\/$/, '');
  return !!sender
    && sender.id === chrome.runtime.id
    && typeof sender.url === 'string'
    && sender.url.startsWith(chrome.runtime.getURL('src/popup/'))
    && (sender.origin === undefined || sender.origin === origin);
}

/**
 * @param {{ type: string, payload?: any }} message
 * @param {chrome.runtime.MessageSender} sender
 * @returns {Promise<object>}
 */
async function handleMessage(message, sender) {
  if (POPUP_ONLY.has(message?.type) && !isPopup(sender)) {
    return { ok: false, error: 'Not allowed.' };
  }

  switch (message.type) {

    case 'CHECK_AVAILABILITY': {
      const { configured } = await getKeyStatus();
      return { ok: true, configured };
    }

    case 'KEY_STATUS':
      return { ok: true, ...(await getKeyStatus()) };

    case 'SET_API_KEY': {
      const apiKey = normalizeApiKey(message.payload?.apiKey);
      if (!apiKey) return { ok: false, error: 'That does not look like an OpenRouter key (it starts with sk-or-).' };
      try {
        await verifyApiKey(apiKey);
      } catch (err) {
        // The generic message says to fix the key in the popup — this is the popup.
        if (err?.code === 'BAD_KEY') return { ok: false, error: 'OpenRouter did not accept that key. Check it and try again.', code: 'BAD_KEY' };
        throw err;
      }
      await saveApiKey(apiKey);
      return { ok: true, ...(await getKeyStatus()) };
    }

    case 'CLEAR_API_KEY':
      await clearApiKey();
      resetSession();
      _context = null;
      return { ok: true, configured: false, hint: '' };

    case 'LIST_MODELS':
      return { ok: true, models: await listModels({ force: !!message.payload?.force }) };

    case 'GENERATE':
      return withRequest(message.payload, async (payload, signal) => {
        const result = await handleGenerate(payload, signal);
        _context = {
          id: payload.requestId,
          messages: payload.messages,
          conversationType: payload.conversationType,
          myName: payload.myName,
          model: result.model,
        };
        const { model: _model, ...rest } = result;
        return { ok: true, contextId: payload.requestId, ...rest };
      });

    case 'GENERATE_MORE':
      return withRequest(message.payload, async (payload, signal) => {
        const result = await handleGenerateMore(payload, signal);
        if (result === CONTEXT_LOST) return { ok: false, code: CONTEXT_LOST };
        return { ok: true, ...result };
      });

    case 'ABORT': {
      _inFlight.get(message.payload?.requestId)?.abort();
      return { ok: true };
    }

    case 'RESET_SESSION': {
      resetSession();
      _context = null;
      return { ok: true };
    }

    default:
      return { ok: false, error: `Unknown message type: ${message.type}` };
  }
}

/**
 * Runs a handler with an abort signal registered under its requestId, and with
 * the keep-alive held for exactly its duration.
 *
 * @template T
 * @param {{ requestId?: string }} payload
 * @param {(payload: any, signal: AbortSignal) => Promise<T>} run
 * @returns {Promise<T>}
 */
async function withRequest(payload = {}, run) {
  const requestId = payload.requestId;
  const controller = new AbortController();
  if (requestId) _inFlight.set(requestId, controller);
  startKeepAlive();

  try {
    return await run(payload, controller.signal);
  } finally {
    if (requestId) _inFlight.delete(requestId);
    stopKeepAlive();
  }
}

/** @param {unknown} err */
function isAbort(err) {
  return err instanceof Error && err.name === 'AbortError';
}

// ── Generate flow ─────────────────────────────────────────────────────────────

/**
 * Full pipeline: classify, find the root message, summarize older history, then
 * prompt with the recent raw window.
 *
 * Classification and root-finding run here rather than in the content script.
 * They are pure functions over the message array the worker already receives,
 * and running them on the chat page's main thread bought nothing but jank.
 *
 * @param {{
 *   messages: import('../content/adapters/base.js').Message[],
 *   conversationType: 'group' | 'direct',
 *   myName: string,
 *   replyCount?: number,
 *   referenceNote?: string,
 *   excludeReplies?: string[],
 *   model?: string,
 *   forceReply?: boolean,
 * }} payload `forceReply`: the user wants drafts whether or not one is needed
 * @param {AbortSignal} [signal]
 */
async function handleGenerate({
  messages,
  conversationType,
  myName: reportedName,
  replyCount = 3,
  referenceNote = '',
  excludeReplies = [],
  model,
  forceReply = false,
}, signal) {
  // The content script passes the model picked on the panel; fall back to the
  // stored preference (the popup's choice) otherwise.
  const chosenModel = model ? sanitizeModel(model) : (await getSettings()).model;

  const myName = resolveMyName(reportedName, messages);

  // Step 1: Heuristics — does this even need a reply, and what is it replying to?
  const classification = classify(messages, { myName });
  const { rootMessage, ackSamples, broadcast } = findRoot(messages);

  // Step 2: Split into raw recent vs. older (summarizable)
  const { rawMessages, olderMessages } = splitBudget(messages, broadcast ? rootMessage : null);

  // Step 3: Summarize older history
  const olderSummary = capSummary(await summarizeHistory(olderMessages));

  // Step 4: Format the raw window as text lines
  const recentRaw = formatRawMessages(rawMessages);

  // Step 5: Build prompt payload
  // A root message and its acknowledgements only mean something in a group
  // thread where several people answered one announcement. Anywhere else the
  // root is a guess, and naming it as the message to respond to made the model
  // answer it instead of a question asked of me after it.
  const isGroup = conversationType === 'group' && broadcast;
  const promptPayload = buildPayload({
    conversationType,
    myName,
    olderSummary,
    rootMessageText: (isGroup && rootMessage?.text) || '',
    ackSamples: isGroup ? ackSamples : [],
    recentRaw,
    replyCount,
    referenceNote,
    excludeReplies,
    forceReply,
  });

  // Step 6: Prompt the model
  const result = await promptForReplies(promptPayload, { model: chosenModel, replyCount, forceReply, signal });

  if (forceReply) {
    return {
      ...result,
      needsReply: true,
      reason: 'Drafted because you asked for it.',
      confidence: 'low', // the UI words this as "optional"
      model: chosenModel,
    };
  }

  // The model decides; the heuristic supplies the confidence the UI grades its
  // wording by, and a reason when the model gave none.
  return {
    ...result,
    replies: result.needsReply ? result.replies : [],
    reason: result.reason || fallbackReason(result.needsReply, classification),
    confidence: classification.confidence,
    model: chosenModel,
  };
}

/**
 * Some apps (WhatsApp) never show the user's own name outside their messages.
 * Without it, "Sami, can you…" does not read as addressing them.
 * @param {string} name
 * @param {import('../content/adapters/base.js').Message[]} messages
 */
function resolveMyName(name, messages) {
  if (name && name !== 'Me') return name;
  const own = messages.findLast(m => m.isMe)?.sender;
  return own && !/^(me|you)\b/i.test(own) ? own : 'Me';
}

/**
 * The heuristic's reason explains the heuristic's verdict, so it only applies
 * when the model reached the same one.
 * @param {boolean} needsReply
 * @param {ReturnType<typeof classify>} classification
 */
function fallbackReason(needsReply, classification) {
  if (classification.needsReply === needsReply) return classification.reason;
  return needsReply ? 'There may be something left to answer.' : 'Nothing is waiting on an answer from you.';
}

/**
 * "Generate more" — prefer the warm session, which already knows the
 * conversation and the earlier suggestions. If the worker was terminated and the
 * session is gone, rebuild from context: the worker's own copy if it survived,
 * otherwise the copy the content script resends.
 *
 * @param {{
 *   contextId?: string,
 *   replyCount?: number,
 *   referenceNote?: string,
 *   previousReplies?: string[],
 *   context?: object,
 * }} payload
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ replies: string[], contextId?: string } | typeof CONTEXT_LOST>}
 */
async function handleGenerateMore({
  requestId,
  contextId,
  replyCount = 3,
  referenceNote = '',
  previousReplies = [],
  context,
}, signal) {
  // The warm session belongs to one conversation. Continuing it for a different
  // one would answer with the wrong chat's context, so the handle has to match
  // what the session was built for.
  const sessionServesThisChat = _context !== null && _context.id === contextId;

  // Models asked for "different" replies still hand back ones already shown.
  const shown = new Set(previousReplies.map(replyKey));
  const fresh = (replies) => replies.filter(r => !shown.has(replyKey(r)));

  if (sessionServesThisChat && hasSession()) {
    try {
      const replies = await promptForMoreReplies(
        buildMorePrompt(replyCount, referenceNote),
        buildMoreSchema(replyCount),
        replyCount,
        { signal },
      );
      const unseen = fresh(replies);
      if (unseen.length > 0) return { replies: unseen, contextId };
    } catch (err) {
      if (isAbort(err)) throw err;
      // Otherwise fall through and rebuild.
    }
  }

  // Cold path. Prefer the worker's retained context; the content script only
  // needs to resend when the worker was torn down between the two clicks.
  const rebuildFrom = (_context && _context.id === contextId) ? _context : context;
  if (!rebuildFrom?.messages) return CONTEXT_LOST;

  const result = await handleGenerate({
    messages: rebuildFrom.messages,
    conversationType: rebuildFrom.conversationType,
    myName: rebuildFrom.myName,
    model: rebuildFrom.model,
    replyCount,
    referenceNote,
    excludeReplies: previousReplies,
    forceReply: true, // they asked for more, so there is a reply to write
  }, signal);

  // Retain what we just rebuilt from under a handle of its own. Without this the
  // worker held nothing after a restart, so every later "generate more" resent
  // the whole conversation rather than only the first one after the restart.
  _context = {
    id: requestId,
    messages: rebuildFrom.messages,
    conversationType: rebuildFrom.conversationType,
    myName: rebuildFrom.myName,
    model: result.model,
  };

  return { replies: fresh(result.replies || []), contextId: requestId };
}
