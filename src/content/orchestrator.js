/**
 * orchestrator.js — The "Generate" click flow controller.
 *
 * Ties together: adapter → message cache → worker → panel.
 *
 * Deliberately thin. Classification and root-finding used to run here, on the
 * chat page's main thread; they now run in the service worker, over the same
 * message array that crosses to it anyway.
 */

import { insertIntoComposer } from './logic/composerInsert.js';
import { getSettings, saveSettings } from '../shared/settings.js';
import { requestModelList } from '../shared/models.js';
import { extensionContextLost, CONTEXT_LOST_TITLE, CONTEXT_LOST_MESSAGE } from '../shared/runtime.js';

/**
 * @param {{
 *   adapter: import('./adapters/base.js').BaseAdapter,
 *   panel: ReturnType<import('./ui/panel.js').createPanel>,
 *   messageCache: ReturnType<import('./logic/messageCache.js').createMessageCache>,
 * }} deps
 */
export function createOrchestrator({ adapter, panel, messageCache }) {

  /**
   * @typedef {{
   *   chatKey: string|null, // the chat it was written for
   *   params: object,       // what Generate was pressed with
   *   context: object,      // re-sent by "Generate more" if the worker lost its session
   *   contextId: string,    // handle the worker holds this conversation under
   *   result: object,       // verdict, reason and summary
   *   rounds: string[][],   // the replies, one entry per press of Generate
   * }} Generation
   */

  /**
   * The last generation of each chat, so closing the panel loses nothing. Kept
   * in this page's memory only: message content is never written to storage.
   * @type {Map<string, Generation>}
   */
  const saved = new Map();
  /** @type {Generation|null} the one the panel is about */
  let current = null;
  let inFlight = null;       // requestId of the request currently running, if any

  /** A new id per request, so the worker can be told to abandon one by name. */
  function nextRequestId() {
    return (crypto.randomUUID?.() ?? `rp-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  }

  /** Opens the panel on this chat's last replies, or the launch screen if it has none. */
  function open() {
    current = saved.get(adapter.chatKey()) ?? null;
    panel.open();
    if (current) showReplies(); else showConfig();
  }

  /** Renders the current generation, every round of it. */
  function showReplies() {
    if (!current) return;
    const { params, context, result, rounds } = current;
    panel.showResults({
      ...result,
      historyNote: chatMovedOn(context.messages)
        ? 'There are newer messages since these were drafted.'
        : result.historyNote,
      replies: rounds[0],
      replyCount: context.replyCount,
      onDraftAnyway: () => onGenerate({ ...params, ignoreClassification: true }),
    });
    for (const replies of rounds.slice(1)) panel.appendReplies(replies, { reveal: false });
  }

  /** @param {import('./adapters/base.js').Message[]} messages what was read back then */
  function chatMovedOn(messages) {
    const then = messages.at(-1);
    const now = messageCache.read(1).messages.at(-1);
    return now !== undefined && (now.text !== then.text || now.isMe !== then.isMe);
  }

  /**
   * The launch/config screen. Generation only starts when the user presses the
   * Generate button.
   */
  async function showConfig() {
    onCancel(); // leaving the replies abandons a "Generate more"
    if (extensionContextLost()) {
      panel.showError(CONTEXT_LOST_TITLE, CONTEXT_LOST_MESSAGE);
      return;
    }
    const settings = await getSettings();
    panel.showConfig(settings, {
      onGenerate: (params) => onGenerate(params),
      hasReplies: current !== null,
    });
    requestModelList().then(models => { if (models.length) panel.setModels(models); });
  }

  /**
   * Sends a message to the service worker and returns its response.
   * @param {string} type
   * @param {object} [payload]
   * @param {{ allowFailure?: boolean }} [opts] resolve rather than throw on a
   *   structured failure, so the caller can act on `code`
   */
  async function workerMessage(type, payload = {}, opts = {}) {
    if (extensionContextLost()) throw new Error(CONTEXT_LOST_MESSAGE);
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({ type, payload }, response => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else if (response?.ok || opts.allowFailure) {
            resolve(response);
          } else {
            reject(new Error(response?.error || 'Worker returned error'));
          }
        });
      } catch (err) {
        // "Extension context invalidated": the extension reloaded mid-call.
        reject(extensionContextLost() ? new Error(CONTEXT_LOST_MESSAGE) : err);
      }
    });
  }

  /** Checks that an OpenRouter key is configured before generating. */
  async function checkAvailability() {
    const resp = await workerMessage('CHECK_AVAILABILITY');
    return resp;
  }

  /**
   * Main entry point — called when the user presses Generate in the panel.
   * @param {{ messageCount?: number, replyCount?: number, referenceNote?: string, model?: string, ignoreClassification?: boolean }} [params]
   */
  async function onGenerate(params = {}) {
    onCancel(); // supersede anything still running

    const requestId = nextRequestId();
    inFlight = requestId;

    panel.open();
    panel.showLoading('Scanning the conversation…');

    /** True once this request has been superseded or cancelled. */
    const stale = () => inFlight !== requestId;

    try {
      // Resolve settings: explicit params (from the config screen) win, else
      // fall back to stored settings. Persist so the popup stays in sync.
      const stored = await getSettings();
      const messageCount = params.messageCount ?? stored.messageCount;
      const replyCount = params.replyCount ?? stored.replyCount;
      const referenceNote = params.referenceNote ?? stored.referenceNote;
      const model = params.model ?? stored.model;
      saveSettings({ messageCount, replyCount, referenceNote, model });

      // ── 1. Check an API key is set ───────────────────────────────────────
      const avail = await checkAvailability();
      if (stale()) return;

      if (!avail.configured) {
        panel.showError(
          'OpenRouter key needed',
          'Click the Reply Pilot icon in the toolbar and add your OpenRouter API key, then try again.'
        );
        return;
      }

      // ── 2. Read the conversation ─────────────────────────────────────────
      panel.showLoading('Scanning the conversation…', 'Gathering recent messages');

      if (!adapter.isChatOpen()) {
        panel.showError('No chat open', 'Open a chat first, then click Reply Pilot.');
        return;
      }

      // messageCount caps the window — your own messages and everyone else's
      // both count toward the total. Reads what the app has rendered plus what
      // the cache has banked, after loading more if that falls short.
      await messageCache.loadOlder(messageCount, stale);
      if (stale()) return;

      // No need to pause the cache's harvester: `read` is synchronous, and
      // harvests are scheduled through timers, so neither can interleave.
      const { messages: read, available } = messageCache.read(messageCount);
      const chatKey = adapter.chatKey();

      // One answer for the whole conversation: rows banked earlier may disagree.
      const isGroup = adapter.isGroupChat(read);
      const messages = read.map(m => ({ ...m, isGroup }));

      if (messages.length === 0) {
        panel.showError(
          'Couldn\'t read messages',
          'The chat DOM structure may have changed. Try refreshing the page.'
        );
        return;
      }

      const historyNote = available < messageCount
        ? `Read ${available} of the ${messageCount} requested. ` + (adapter.hasStableTimestamps
          ? 'The chat did not load any more.'
          : 'Scroll up in the chat to load more.')
        : '';

      // ── 3. Hand off to the worker ────────────────────────────────────────
      // Classification and root-finding happen there. They are pure functions
      // over `messages`, which is crossing to the worker regardless, and running
      // them here would block the chat page for no benefit.
      panel.showLoading('Drafting replies…', `Sending to ${model} via OpenRouter`);

      const myName = adapter.getMyName();
      const conversationType = isGroup ? 'group' : 'direct';

      const result = await workerMessage('GENERATE', {
        requestId,
        messages,
        conversationType,
        myName,
        replyCount,
        referenceNote,
        model,
        forceReply: params.ignoreClassification === true,
      });
      if (stale()) return;

      // ── 4. Keep and render the results ───────────────────────────────────
      current = {
        chatKey,
        params,
        context: { messages, conversationType, myName, replyCount, referenceNote, model },
        contextId: result.contextId,
        result: {
          needsReply: result.needsReply,
          confidence: result.confidence,
          reason: result.reason,
          summary: result.summary,
          historyNote,
        },
        rounds: [result.replies || []],
      };
      if (chatKey !== null) saved.set(chatKey, current);
      showReplies();

    } catch (err) {
      if (stale()) return; // we asked for this — not an error to report

      console.error('[ReplyPilot] orchestrator error:', err);

      if (extensionContextLost()) panel.showError(CONTEXT_LOST_TITLE, CONTEXT_LOST_MESSAGE);
      else panel.showError('Generation failed', err.message || 'Unexpected error. Please try again.');
    } finally {
      if (inFlight === requestId) inFlight = null;
    }
  }

  /**
   * Called when "Generate more" is clicked. Re-sends the stored context so the
   * worker can rebuild even if its warm session was terminated.
   */
  async function onGenerateMore() {
    const generation = current;
    if (!generation) {
      panel.showToast('Generate replies first.');
      return;
    }
    const { context } = generation;
    const previousReplies = generation.rounds.flat();
    onCancel(); // supersede anything still running

    const requestId = nextRequestId();
    inFlight = requestId;

    try {
      // The worker normally still holds the conversation under `contextId`, so
      // the common case sends a handle rather than the whole thread again.
      let result = await workerMessage('GENERATE_MORE', {
        requestId,
        contextId: generation.contextId,
        replyCount: context.replyCount,
        referenceNote: context.referenceNote,
        previousReplies,
      }, { allowFailure: true });

      // Only when the worker was torn down between clicks does the full context
      // need to cross again.
      if (result?.code === 'CONTEXT_LOST') {
        result = await workerMessage('GENERATE_MORE', {
          requestId,
          replyCount: context.replyCount,
          referenceNote: context.referenceNote,
          previousReplies,
          context: {
            messages: context.messages,
            conversationType: context.conversationType,
            myName: context.myName,
            model: context.model,
          },
        });
      } else if (!result?.ok) {
        throw new Error(result?.error || 'Worker returned error');
      }

      if (inFlight !== requestId) return;

      // The worker hands back the handle it now holds the conversation under —
      // after a cold rebuild that is a new one.
      if (result.contextId) generation.contextId = result.contextId;

      const replies = result.replies || [];
      if (replies.length > 0) generation.rounds.push(replies);
      panel.appendReplies(replies);
    } catch (err) {
      if (inFlight !== requestId) return;
      console.error('[ReplyPilot] generateMore error:', err);
      panel.showToast('Failed to generate more — try reopening the panel.');
    } finally {
      if (inFlight === requestId) inFlight = null;
    }
  }

  /**
   * Handles inserting a reply into the composer.
   * @param {string} text
   */
  function onInsert(text) {
    if (adapter.chatKey() !== current?.chatKey) {
      panel.showToast('You switched chats. This reply was for the other one.');
      return;
    }
    const box = adapter.getComposerBox();
    const success = insertIntoComposer(box, text);
    if (success) {
      panel.showToast('✓ Reply inserted');
    } else {
      panel.showToast('Couldn\'t insert — copy and paste manually.');
    }
  }

  /**
   * Abandons whatever is in flight. Called when the panel closes, when the chat
   * changes underneath us, and before starting a fresh generate.
   *
   * Previously a closed panel left the model running and the worker's keep-alive
   * ticking until it finished.
   */
  function onCancel() {
    if (inFlight === null) return;
    const requestId = inFlight;
    inFlight = null;
    workerMessage('ABORT', { requestId }, { allowFailure: true }).catch(() => {
      // The worker may already be gone; the request dies with it either way.
    });
  }

  return { open, showConfig, showReplies, onGenerate, onGenerateMore, onInsert, onCancel };
}
