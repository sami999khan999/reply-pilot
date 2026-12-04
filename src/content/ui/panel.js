/**
 * panel.js — Slide-in panel with all UI states.
 *
 * States: config (launch screen), loading, results, error.
 *
 * Two things shape the implementation. Every piece of text that came from the
 * conversation or the model is written with `textContent`, never interpolated
 * into markup — so there is no hand-rolled HTML escaping to get wrong, and reply
 * text never round-trips through a `data-` attribute. And all interaction runs
 * through delegated listeners on the panel root, so appending a batch of replies
 * costs one insertion rather than re-binding every card that came before it.
 *
 * @param {ShadowRoot} shadow
 * @param {{
 *   onClose: () => void,
 *   onGenerateMore: () => void | Promise<void>,
 *   onInsert: (text: string) => void,
 *   onShowConfig: () => void,
 *   onShowReplies: () => void,
 *   onRetry?: () => void,
 * }} opts
 */
import {
  clampMessageCount,
  clampReplyCount,
  sanitizeReference,
  formatEstimate,
  MESSAGE_COUNT_MIN,
  MESSAGE_COUNT_MAX,
  REPLY_COUNT_MIN,
  REPLY_COUNT_MAX,
  REFERENCE_MAX_LEN,
  sanitizeModel,
} from '../../shared/settings.js';
import { createModelPicker } from '../../shared/models.js';
import { enhanceScroll } from '../../shared/scroll.js';

/** The Reply Pilot mark (icons/icon.svg): a speech bubble carrying a paper plane. */
const ICON_LOGO = '<svg class="rp-logo-mark" viewBox="24 28 80 80" aria-hidden="true"><path class="rp-logo-bubble" d="M42 28h44a18 18 0 0 1 18 18v28a18 18 0 0 1-18 18H58l-18 14a3 3 0 0 1-4.8-2.4V91.2A18 18 0 0 1 24 74V46a18 18 0 0 1 18-18z"/><path class="rp-logo-plane" d="M41 59 87 40 62 67z"/><path class="rp-logo-plane rp-logo-plane-2" d="M62 67 87 40 75 82z"/></svg>';
const ICON_SEND = '<svg viewBox="0 0 24 24"><path d="M22 2L11 13M22 2L15 22l-4-9-9-4 20-7z"/></svg>';
const ICON_COPY = '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const ICON_TICK = '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>';
const ICON_REFRESH = '<svg viewBox="0 0 24 24"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.4"/></svg>';
const ICON_BACK = '<svg viewBox="0 0 24 24"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>';
const ICON_ALERT = '<svg class="rp-status-icon" viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
const ICON_CHECK = '<svg class="rp-status-icon" viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

const COPIED_RESET_MS = 1800;

export function createPanel(shadow, { onClose, onGenerateMore, onInsert, onShowConfig, onShowReplies, onRetry }) {
  // ── Panel shell ────────────────────────────────────────────────────────────
  const panel = document.createElement('div');
  panel.id = 'rp-panel';
  panel.setAttribute('role', 'complementary');
  panel.setAttribute('aria-label', 'Reply Pilot');

  panel.innerHTML = `
    <div class="rp-panel-header">
      <div class="rp-pass">
        <div class="rp-pass-main">
          <div class="rp-panel-logo">${ICON_LOGO}</div>
          <div class="rp-panel-title">
            <h2>Reply Pilot</h2>
            <span>Chat replies, drafted for you</span>
          </div>
        </div>
        <button class="rp-close-btn" data-action="close" aria-label="Close panel" title="Close">
          <svg viewBox="0 0 24 24">
            <line x1="18" y1="6" x2="6" y2="18"/>
            <line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
    </div>
    <div class="rp-panel-nav" id="rp-panel-nav"></div>
    <div class="rp-panel-body scroll" data-scroll-area="rp-panel-body-area" id="rp-panel-body"></div>
    <div class="rp-panel-footer" id="rp-panel-footer" style="display:none;"></div>
  `;

  shadow.appendChild(panel);

  const body = panel.querySelector('#rp-panel-body');
  const footer = panel.querySelector('#rp-panel-footer');
  const nav = panel.querySelector('#rp-panel-nav');
  enhanceScroll(body);

  // ── State ──────────────────────────────────────────────────────────────────
  let batchCount = 0;
  let currentReplyCount = 3;
  /** Reply text, indexed by a card's data-idx. Cards hold the index, not the text. */
  let replyTexts = [];
  /** Per-render callbacks supplied by the orchestrator. */
  let onGenerateConfig = null;
  let onDraftAnyway = null;
  /** The model list, once the worker has fetched it; kept across config renders. */
  let modelList = [];
  /** The config screen's model picker, while that screen is showing. */
  let modelPicker = null;

  // ── Delegated interaction ──────────────────────────────────────────────────
  // One listener for the panel's whole lifetime, instead of re-binding every
  // reply card's buttons after each appended batch.

  panel.addEventListener('click', (event) => {
    const el = event.target.closest?.('[data-action]');
    if (!el) return;

    switch (el.dataset.action) {
      case 'close':        close(); onClose(); break;
      case 'insert':       onInsert(replyTexts[Number(el.dataset.idx)] ?? ''); break;
      case 'copy':         copyReply(el); break;
      case 'generate':     onGenerateConfig?.(readConfig()); break;
      case 'more':         generateMore(el); break;
      case 'show-config':  onShowConfig(); break;
      case 'show-replies': onShowReplies(); break;
      case 'draft-anyway': onDraftAnyway?.(); break;
      case 'retry':
        if (onRetry) onRetry();
        else { close(); onClose(); }
        break;
    }
  });

  panel.addEventListener('input', (event) => {
    if (event.target.classList?.contains('rp-slider')) refreshConfig();
  });

  // ── Public API ─────────────────────────────────────────────────────────────

  function open() { panel.classList.add('open'); }
  function close() { panel.classList.remove('open'); }

  /**
   * Launch/config screen. Nothing generates until the user presses Generate.
   * @param {{ messageCount: number, replyCount: number, referenceNote: string, model: string }} settings
   * @param {{ onGenerate: (params: object) => void, hasReplies?: boolean }} handlers
   */
  function showConfig(settings, handlers) {
    resetState();
    onGenerateConfig = handlers.onGenerate;
    if (handlers.hasReplies) showNav('show-replies', 'Back to replies');

    const mc = clampMessageCount(settings.messageCount);
    const rc = clampReplyCount(settings.replyCount);

    body.innerHTML = `
      <div class="rp-config">
        <div class="rp-field">
          <div class="rp-field-head">
            <div class="rp-field-text">
              <label class="rp-field-title" for="rp-cfg-messages">Messages to read</label>
              <p class="rp-field-hint">Latest in the chat, yours and theirs</p>
            </div>
            <output class="rp-chip" id="rp-cfg-messages-val">${mc}</output>
          </div>
          <input type="range" class="rp-slider" id="rp-cfg-messages"
            min="${MESSAGE_COUNT_MIN}" max="${MESSAGE_COUNT_MAX}" step="1" value="${mc}"
            aria-label="Messages to read">
        </div>

        <div class="rp-field">
          <div class="rp-field-head">
            <div class="rp-field-text">
              <label class="rp-field-title" for="rp-cfg-replies">Reply options</label>
              <p class="rp-field-hint">How many drafts each round</p>
            </div>
            <output class="rp-chip" id="rp-cfg-replies-val">${rc}</output>
          </div>
          <input type="range" class="rp-slider" id="rp-cfg-replies"
            min="${REPLY_COUNT_MIN}" max="${REPLY_COUNT_MAX}" step="1" value="${rc}"
            aria-label="Number of reply options">
        </div>

        <div class="rp-field">
          <div class="rp-field-head">
            <div class="rp-field-text">
              <span class="rp-field-title">Model</span>
              <p class="rp-field-hint">For this chat; the popup sets the default</p>
            </div>
          </div>
          <div id="rp-cfg-model"></div>
        </div>

        <div class="rp-field">
          <div class="rp-field-head">
            <div class="rp-field-text">
              <label class="rp-field-title" for="rp-cfg-ref">Note for the replies</label>
              <p class="rp-field-hint">Optional</p>
            </div>
          </div>
          <textarea class="rp-textarea" id="rp-cfg-ref" rows="2" maxlength="${REFERENCE_MAX_LEN}"
            placeholder="e.g. keep it formal · say I'll be 10 min late · reply in Bangla"></textarea>
        </div>

        <button class="rp-btn rp-btn-primary rp-launch-btn" data-action="generate">
          ${ICON_SEND}
          Generate replies
          <span class="rp-launch-est" id="rp-cfg-estimate">${formatEstimate(mc, rc)}</span>
        </button>
      </div>
    `;

    // User-supplied text is assigned, never interpolated.
    body.querySelector('#rp-cfg-ref').value = sanitizeReference(settings.referenceNote);
    modelPicker = createModelPicker(document, { value: settings.model, label: 'Model' });
    modelPicker.setModels(modelList);
    body.querySelector('#rp-cfg-model').appendChild(modelPicker.el);

    paintSlider(body.querySelector('#rp-cfg-messages'));
    paintSlider(body.querySelector('#rp-cfg-replies'));
  }

  /**
   * Supplies the full model list once it arrives; refreshes the picker if the
   * config screen is showing.
   * @param {{ id: string, name: string, free?: boolean }[]} models
   */
  function setModels(models) {
    modelList = Array.isArray(models) ? models : [];
    modelPicker?.setModels(modelList);
  }

  function showLoading(label = 'Reading conversation…', sub = '') {
    resetState();
    body.innerHTML = `
      <div class="rp-state-loading">
        <div class="rp-radar"><span class="rp-radar-blip"></span></div>
        <p class="rp-loading-label"></p>
        ${sub ? '<p class="rp-loading-sub"></p>' : ''}
      </div>
    `;
    body.querySelector('.rp-loading-label').textContent = label;
    if (sub) body.querySelector('.rp-loading-sub').textContent = sub;
  }

  /**
   * @param {{
   *   needsReply: boolean,
   *   confidence: 'high'|'medium'|'low',
   *   reason: string,
   *   summary?: string,
   *   replies?: string[],
   *   replyCount?: number,
   *   historyNote?: string,
   *   onDraftAnyway?: () => void,
   * }} result
   */
  function showResults(result) {
    const { needsReply, confidence, reason, summary, replies = [], replyCount, historyNote } = result;

    resetState();
    onDraftAnyway = result.onDraftAnyway || null;
    showNav('show-config', 'Back to options');
    if (replyCount) currentReplyCount = clampReplyCount(replyCount);

    body.appendChild(renderStatus(needsReply, confidence, reason));

    if (historyNote) {
      body.appendChild(makeEl('p', 'rp-history-note', historyNote));
    }

    if (summary) {
      const block = makeEl('div', 'rp-summary-block');
      block.appendChild(makeEl('div', 'rp-section-label', 'Summary'));
      block.appendChild(makeEl('p', 'rp-summary-text', summary));
      body.appendChild(block);
    }

    if (replies.length > 0) {
      body.appendChild(makeEl('div', 'rp-replies-header', 'Suggested replies'));
      body.appendChild(buildReplyCards(replies));
      batchCount = 1;
      showFooter();
    } else if (onDraftAnyway) {
      const wrap = makeEl('p');
      wrap.style.cssText = 'text-align:center;margin-top:20px;';
      const btn = makeEl('button', 'rp-draft-anyway', 'Draft a reply anyway →');
      btn.dataset.action = 'draft-anyway';
      wrap.appendChild(btn);
      body.appendChild(wrap);
    }
  }

  /** Appends a new batch of reply cards below the existing ones. */
  function appendReplies(replies = [], { reveal = true } = {}) {
    if (replies.length === 0) return;
    batchCount++;

    const divider = makeEl('div', 'rp-batch-divider', `Round ${batchCount}`);
    body.appendChild(divider);

    const cards = buildReplyCards(replies);
    const firstCard = cards.firstElementChild;
    body.appendChild(cards);

    showFooter();
    // Scrolling into view beats reading scrollHeight, which forces a layout.
    if (reveal) (firstCard || divider).scrollIntoView({ block: 'nearest' });
  }

  function showError(title = 'Something went wrong', desc = '') {
    resetState();
    showNav('show-config', 'Back to options');
    body.innerHTML = `
      <div class="rp-error-state">
        <div class="rp-error-icon">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        </div>
        <p class="rp-error-title"></p>
        ${desc ? '<p class="rp-error-desc"></p>' : ''}
        <button class="rp-btn rp-btn-ghost" data-action="retry" style="margin-top:8px;">Try Again</button>
      </div>
    `;
    body.querySelector('.rp-error-title').textContent = title;
    if (desc) body.querySelector('.rp-error-desc').textContent = desc;
  }

  function showToast(msg, durationMs = 2200) {
    shadow.querySelector('.rp-toast')?.remove();

    const toast = makeEl('div', 'rp-toast', msg);
    shadow.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('fade-out');
      setTimeout(() => toast.remove(), 350);
    }, durationMs);
  }

  // ── Rendering helpers ──────────────────────────────────────────────────────

  /** Clears per-render state so a stale handler can never fire against new UI. */
  function resetState() {
    batchCount = 0;
    replyTexts = [];
    onGenerateConfig = null;
    onDraftAnyway = null;
    modelPicker?.destroy();
    modelPicker = null;
    footer.style.display = 'none';
    footer.replaceChildren();
    nav.replaceChildren();
    body.replaceChildren();
    body.scrollTop = 0; // every screen starts at its top
  }

  /** The way back to the other screen, above the scrolling part of the panel. */
  function showNav(action, label) {
    const btn = makeEl('button', 'rp-btn rp-btn-ghost');
    btn.dataset.action = action;
    btn.innerHTML = ICON_BACK;
    btn.appendChild(document.createTextNode(label));
    nav.replaceChildren(btn);
  }

  function renderStatus(needsReply, confidence, reason) {
    let cls = 'needed';
    let title = 'Reply needed';
    let icon = ICON_CHECK;

    if (!needsReply) {
      cls = 'not-needed';
      title = 'No reply needed';
    } else if (confidence === 'low') {
      cls = 'optional';
      title = 'A short reply is optional';
      icon = ICON_ALERT;
    }

    const wrap = makeEl('div', `rp-reply-status ${cls}`);
    wrap.innerHTML = icon;

    const text = makeEl('div', 'rp-status-text');
    text.appendChild(makeEl('strong', '', title));
    text.appendChild(document.createTextNode(reason || ''));
    wrap.appendChild(text);

    return wrap;
  }

  /**
   * Builds a batch of reply cards into a fragment — one insertion into the live
   * tree rather than one per card.
   * @param {string[]} replies
   */
  function buildReplyCards(replies) {
    const fragment = document.createDocumentFragment();

    for (let i = 0; i < replies.length; i++) {
      const idx = replyTexts.push(replies[i]) - 1;

      const card = makeEl('div', 'rp-reply-card');
      card.dataset.cardIndex = String(idx);

      card.appendChild(makeEl('span', 'rp-reply-card-badge', String(idx + 1).padStart(2, '0')));
      card.appendChild(makeEl('p', 'rp-reply-card-text', replies[i]));

      const actions = makeEl('div', 'rp-reply-card-actions');
      actions.appendChild(actionButton('insert', idx, 'rp-btn rp-btn-primary rp-insert-btn', ICON_SEND, 'Insert'));
      actions.appendChild(actionButton('copy', idx, 'rp-btn rp-btn-ghost rp-copy-btn', ICON_COPY, 'Copy'));
      card.appendChild(actions);

      fragment.appendChild(card);
    }

    return fragment;
  }

  function actionButton(action, idx, className, icon, label) {
    const btn = makeEl('button', className);
    btn.dataset.action = action;
    btn.dataset.idx = String(idx);
    btn.innerHTML = icon;
    btn.appendChild(document.createTextNode(` ${label}`));
    return btn;
  }

  function showFooter() {
    footer.style.display = '';
    footer.replaceChildren();

    const btn = makeEl('button', 'rp-generate-more-btn');
    btn.dataset.action = 'more';
    btn.innerHTML = ICON_REFRESH;
    btn.appendChild(makeEl('span', 'rp-gen-more-label', `Generate ${currentReplyCount} more`));
    footer.appendChild(btn);
  }

  async function generateMore(btn) {
    btn.disabled = true;
    const label = btn.querySelector('.rp-gen-more-label');
    if (label) label.textContent = 'Generating…';
    try {
      await onGenerateMore();
    } finally {
      // appendReplies rebuilds the footer on success; this covers failures. If
      // the button is gone, so may be the screen it belonged to.
      if (btn.isConnected) showFooter();
    }
  }

  async function copyReply(btn) {
    const text = replyTexts[Number(btn.dataset.idx)] ?? '';
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      showToast('Copy failed — clipboard permission denied.');
      return;
    }

    const original = btn.innerHTML;
    const originalClass = btn.className;
    btn.className = 'rp-btn rp-btn-success';
    btn.innerHTML = `${ICON_TICK} Copied!`;
    setTimeout(() => {
      btn.className = originalClass;
      btn.innerHTML = original;
    }, COPIED_RESET_MS);
  }

  // ── Config screen ──────────────────────────────────────────────────────────

  function readConfig() {
    return {
      messageCount: clampMessageCount(body.querySelector('#rp-cfg-messages')?.value),
      replyCount: clampReplyCount(body.querySelector('#rp-cfg-replies')?.value),
      referenceNote: sanitizeReference(body.querySelector('#rp-cfg-ref')?.value),
      model: sanitizeModel(modelPicker?.value),
    };
  }

  function refreshConfig() {
    const messages = body.querySelector('#rp-cfg-messages');
    const replies = body.querySelector('#rp-cfg-replies');
    if (!messages || !replies) return;

    body.querySelector('#rp-cfg-messages-val').textContent = messages.value;
    body.querySelector('#rp-cfg-replies-val').textContent = replies.value;
    paintSlider(messages);
    paintSlider(replies);
    body.querySelector('#rp-cfg-estimate').textContent =
      formatEstimate(Number(messages.value), Number(replies.value));
  }

  function paintSlider(el) {
    if (!el) return;
    const min = Number(el.min);
    const max = Number(el.max);
    const pct = ((Number(el.value) - min) / (max - min)) * 100;
    el.style.backgroundSize = `${pct}% 100%`;
  }

  return {
    panel,
    open,
    close,
    showConfig,
    setModels,
    showLoading,
    showResults,
    appendReplies,
    showError,
    showToast,
  };
}

// ── Small DOM helpers ────────────────────────────────────────────────────────

/**
 * @param {string} tag
 * @param {string} [className]
 * @param {string} [text] assigned as textContent — never parsed as markup
 */
function makeEl(tag, className = '', text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}
