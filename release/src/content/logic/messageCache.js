/**
 * messageCache.js — passive, per-chat message accumulation.
 *
 * Both host apps virtualize their message lists: only a window of rows is in the
 * DOM, and there is no supported API for history that has scrolled out of it.
 * The previous approach forced that history back by driving `scrollTop` to 0 up
 * to fifteen times per generate, which made the app tear down and rebuild
 * thousands of nodes and yanked the user's viewport around.
 *
 * So we stop asking for history and start noticing it. A scoped observer on the
 * message list banks rows as the app renders them naturally — on open, on scroll,
 * on receive — into a per-chat buffer. Over a session that buffer holds far more
 * than any single scrape asks for, and Generate never has to scroll.
 *
 * Everything here is arranged so the observer callback is O(1): it sets a flag
 * and schedules an idle harvest. No work happens on the app's critical path.
 */

/** How long to wait for quiet before harvesting, once something has changed. */
const HARVEST_DELAY_MS = 250;

/** Upper bound on an idle callback's wait, so a busy page still gets harvested. */
const HARVEST_TIMEOUT_MS = 2000;

const requestIdle = typeof requestIdleCallback === 'function'
  ? requestIdleCallback
  : (fn) => setTimeout(fn, HARVEST_DELAY_MS);

const cancelIdle = typeof cancelIdleCallback === 'function'
  ? cancelIdleCallback
  : clearTimeout;

/**
 * @param {{
 *   adapter: import('../adapters/base.js').BaseAdapter,
 *   capacity: number,
 * }} deps
 */
export function createMessageCache({ adapter, capacity }) {
  /** @type {MutationObserver|null} */
  let observer = null;
  /** @type {Element|null} */
  let observed = null;
  /** @type {string|null} */
  let signature = null;
  /** Everything known about the open chat, oldest first. */
  /** @type {import('../adapters/base.js').Message[]} */
  let store = [];

  let idleHandle = null;
  let timerHandle = null;

  /**
   * Only platforms with a real per-message timestamp can have separate scrapes
   * merged into one timeline. Where ordering is positional (Messenger), the
   * cache degrades to a straight read of what is on screen.
   */
  const mergeable = adapter.hasStableTimestamps === true;

  // ── Harvesting ─────────────────────────────────────────────────────────────

  /** Drops everything when the open chat changes underneath us. */
  function syncSignature() {
    const current = adapter.chatSignature();
    if (current === signature) return;
    signature = current;
    store = [];
  }

  /**
   * Merges one scrape: an unbroken run of messages, in the page's own order.
   * Where it overlaps what is banked, that order wins. Timestamps can be as
   * coarse as a minute, so they only place a run that overlaps nothing.
   * @param {import('../adapters/base.js').Message[]} run
   */
  function absorb(run) {
    if (run.length === 0) return;

    const ids = new Set(run.map(m => m.id));
    let start = store.findIndex(m => ids.has(m.id));
    let end = store.findLastIndex(m => ids.has(m.id)) + 1;
    if (start === -1) {
      const later = store.findIndex(m => m.ts > run[run.length - 1].ts);
      start = end = later === -1 ? store.length : later;
    }

    // Over capacity: keep the newest, since that is what a read asks for.
    store = [...store.slice(0, start), ...run, ...store.slice(end)].slice(-capacity);
  }

  function harvest() {
    idleHandle = null;
    if (!mergeable) return;

    try {
      syncSignature();
      absorb(adapter.scrapeSync(capacity));
    } catch {
      // The host DOM was mid-render. The next mutation reschedules us.
    }
  }

  /** Coalesces any number of mutations into one idle harvest. */
  function schedule() {
    if (idleHandle !== null || timerHandle !== null) return;
    timerHandle = setTimeout(() => {
      timerHandle = null;
      idleHandle = requestIdle(harvest, { timeout: HARVEST_TIMEOUT_MS });
    }, HARVEST_DELAY_MS);
  }

  // ── Observation ────────────────────────────────────────────────────────────

  /**
   * Attaches to the message list. Scoped to that container rather than
   * document.body, and with a callback that does nothing but set a flag.
   */
  function start() {
    if (!mergeable) return;

    const list = adapter.getMessageList();
    if (!list) return;
    if (observer !== null && observed === list) return;

    stop();
    observed = list;
    observer = new MutationObserver(schedule);
    observer.observe(list, { childList: true, subtree: true });
    schedule(); // bank whatever is already rendered
  }

  function stop() {
    if (observer !== null) {
      observer.disconnect();
      observer = null;
    }
    observed = null;
    if (idleHandle !== null) { cancelIdle(idleHandle); idleHandle = null; }
    if (timerHandle !== null) { clearTimeout(timerHandle); timerHandle = null; }
  }

  function reset() {
    store = [];
    signature = null;
  }

  // ── Reading ────────────────────────────────────────────────────────────────

  /**
   * Returns the most recent `limit` messages known for the open chat, combining
   * what is banked with a fresh read of what is rendered right now.
   *
   * `available` is how many we could actually find. When it falls short of
   * `limit`, the caller tells the user rather than scrolling to close the gap.
   *
   * @param {number} limit
   * @returns {{ messages: import('../adapters/base.js').Message[], available: number, requested: number }}
   */
  function read(limit) {
    if (!mergeable) {
      const fresh = adapter.scrapeSync(limit);
      return { messages: fresh, available: fresh.length, requested: limit };
    }

    // Read up to capacity rather than just `limit`, so a first read — before the
    // observer has had a chance to bank anything — sees everything rendered.
    // Otherwise `available` could never tell "exactly enough" from "far more".
    const fresh = adapter.scrapeSync(Math.max(limit, capacity));

    syncSignature();
    absorb(fresh);

    return {
      messages: store.slice(-limit),
      available: store.length,
      requested: limit,
    };
  }

  return { start, stop, reset, read, get size() { return store.length; } };
}
