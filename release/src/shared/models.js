/**
 * models.js — The model picker, shared by the popup and the in-page panel.
 *
 * A custom dropdown rather than a <select>: native option lists can't be
 * themed, can't show a price beside a name, and can't be searched. Model names
 * come from OpenRouter, so everything is written with textContent and never
 * parsed as markup.
 *
 * Styling uses only the --rp-* tokens, which the popup defines and the panel
 * gets per site from ui/theme.js, so the picker is on-theme in both.
 */

import { sanitizeModel } from './settings.js';
import { enhanceScroll } from './scroll.js';

/**
 * @typedef {{ id: string, name: string, free?: boolean, prompt?: number|null, completion?: number|null }} ModelInfo
 * prompt/completion are USD per million tokens; null when OpenRouter does not
 * give a fixed price (the auto router).
 */

/** Shown first. Only those OpenRouter still lists are kept once the list loads. */
export const RECOMMENDED_MODELS = [
  { id: 'anthropic/claude-haiku-5.5', name: 'Claude Haiku 5.5' },
  { id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet 5.5' },
  { id: 'google/gemini-omni-1.2-flash', name: 'Gemini Omni 1.2 Flash' },
  { id: 'deepseek/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
  { id: 'qwen/qwen3.8-flash', name: 'Qwen 3.8 Flash' },
  { id: 'meta-llama/llama-3.3-70b-instruct', name: 'Llama 3.3 70B' },
  { id: 'openrouter/auto', name: 'Auto (OpenRouter picks)' },
];

/**
 * Asks the worker for the model list. Resolves to [] on any failure, so the
 * picker falls back to the recommended set.
 * @param {{ force?: boolean }} [opts]
 * @returns {Promise<ModelInfo[]>}
 */
export function requestModelList(opts = {}) {
  return new Promise(resolve => {
    try {
      chrome.runtime.sendMessage({ type: 'LIST_MODELS', payload: { force: !!opts.force } }, response => {
        if (chrome.runtime.lastError || !response?.ok) resolve([]);
        else resolve(Array.isArray(response.models) ? response.models : []);
      });
    } catch {
      resolve([]);
    }
  });
}

// ── Price formatting ─────────────────────────────────────────────────────────

/** @param {number|null|undefined} n USD per 1M tokens */
export function formatPrice(n) {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return null;
  if (n === 0) return '$0';
  if (n < 0.01) return '<$0.01';
  if (n >= 10) return `$${Math.round(n)}`;
  return `$${n.toFixed(2)}`;
}

/**
 * What a model costs, for display.
 * @param {ModelInfo|undefined} m
 * @returns {{ kind: 'free' } | { kind: 'price', text: string } | { kind: 'none' }}
 */
export function describePrice(m) {
  if (!m) return { kind: 'none' };
  if (m.free) return { kind: 'free' };
  const input = formatPrice(m.prompt);
  const output = formatPrice(m.completion);
  if (!input || !output) return { kind: 'none' };
  return { kind: 'price', text: `${input} / ${output}` };
}

// ── The picker ───────────────────────────────────────────────────────────────

/** The Free tag already says it, so "(free)" in the name is only noise beside it. */
function displayName(m) {
  return m.free ? m.name.replace(/\s*\(free\)\s*$/i, '') : m.name;
}

const CHEVRON = '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
const SEARCH = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/></svg>';

let pickerSeq = 0;

/** List heights, and what the search row, footer and gap add around the list. */
const MAX_LIST = 252;
const MIN_LIST = 120;
const POP_CHROME = 90;
const POP_HEIGHT = MAX_LIST + POP_CHROME;

/**
 * Builds a model picker.
 *
 * @param {Document} doc the document to create nodes in
 * @param {{ value: string, onChange?: (id: string) => void, label?: string, inline?: boolean }} opts
 *   inline: the list opens in the flow, pushing content down, instead of
 *   floating — for the popup, whose window would otherwise clip it.
 */
export function createModelPicker(doc, { value, onChange, label = 'Model', inline = false }) {
  const uid = `rp-mp-${++pickerSeq}`;
  let selected = sanitizeModel(value);
  /** @type {ModelInfo[]} */
  let models = [];
  let open = false;
  let activeIndex = -1;
  /** @type {HTMLElement[]} the option rows currently rendered, in order */
  let rows = [];
  let scroll = null;

  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const root = el('div', inline ? 'mp mp--inline' : 'mp');

  const trigger = el('button', 'mp-trigger');
  trigger.type = 'button';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', `${uid}-list`);
  trigger.setAttribute('aria-label', label);
  const triggerName = el('span', 'mp-trigger-name');
  const triggerMeta = el('span', 'mp-trigger-meta');
  const triggerText = el('span', 'mp-trigger-text');
  triggerText.append(triggerName, triggerMeta);
  const chevron = el('span', 'mp-chevron');
  chevron.innerHTML = CHEVRON;
  trigger.append(triggerText, chevron);

  const pop = el('div', 'mp-pop');
  pop.hidden = true;

  const searchWrap = el('label', 'mp-search');
  const searchIcon = el('span', 'mp-search-icon');
  searchIcon.innerHTML = SEARCH;
  const search = el('input');
  search.type = 'text';
  search.placeholder = 'Search models';
  search.autocomplete = 'off';
  search.spellcheck = false;
  search.setAttribute('aria-label', 'Search models');
  search.setAttribute('aria-controls', `${uid}-list`);
  searchWrap.append(searchIcon, search);

  const list = el('div', 'mp-list scroll');
  list.id = `${uid}-list`;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', label);

  const foot = el('div', 'mp-foot', 'Prices per 1M tokens · input / output');

  pop.append(searchWrap, list, foot);
  root.append(trigger, pop);

  // ── Rendering ──

  function info(id) {
    const model = models.find(m => m.id === id);
    const rec = RECOMMENDED_MODELS.find(m => m.id === id);
    if (model && rec) return { ...model, name: rec.name };
    return model ?? rec ?? { id, name: id };
  }

  function priceNode(m) {
    const price = describePrice(m);
    if (price.kind === 'free') return el('span', 'mp-tag mp-tag-free', 'Free');
    if (price.kind === 'price') return el('span', 'mp-price', price.text);
    return null;
  }

  function renderTrigger() {
    const m = info(selected);
    triggerName.textContent = displayName(m);
    triggerMeta.replaceChildren();
    const price = priceNode(m);
    if (price) triggerMeta.appendChild(price);
    trigger.title = m.id;
  }

  function renderList() {
    const query = search.value.trim().toLowerCase();
    const byId = new Map(models.map(m => [m.id, m]));
    // Recommended rows keep their short names but take OpenRouter's prices.
    const recommended = models.length
      ? RECOMMENDED_MODELS.filter(r => byId.has(r.id)).map(r => ({ ...byId.get(r.id), name: r.name }))
      : RECOMMENDED_MODELS;
    const recommendedIds = new Set(recommended.map(m => m.id));

    const sections = [];
    if (query) {
      const pool = [...recommended, ...models.filter(m => !recommendedIds.has(m.id))];
      const hits = pool.filter(m => m.name.toLowerCase().includes(query) || m.id.toLowerCase().includes(query));
      sections.push([`${hits.length} result${hits.length === 1 ? '' : 's'}`, hits]);
    } else {
      sections.push(['Recommended', recommended]);
      const rest = models.filter(m => !recommendedIds.has(m.id));
      if (rest.length) sections.push([`All models · ${rest.length}`, rest]);
    }

    const frag = doc.createDocumentFragment();
    rows = [];
    for (const [title, items] of sections) {
      frag.appendChild(el('div', 'mp-group', title));
      for (const m of items) frag.appendChild(renderRow(m));
    }
    if (rows.length === 0) frag.appendChild(el('div', 'mp-empty', 'No models match.'));
    list.replaceChildren(frag);

    activeIndex = Math.max(0, rows.findIndex(r => r.dataset.id === selected));
    paintActive(false);
    scroll?.update();
  }

  function renderRow(m) {
    const row = el('div', 'mp-option');
    row.id = `${uid}-opt-${rows.length}`;
    row.setAttribute('role', 'option');
    row.dataset.id = m.id;
    row.dataset.index = String(rows.length);
    const isSelected = m.id === selected;
    row.setAttribute('aria-selected', String(isSelected));

    const check = el('span', 'mp-check');
    if (isSelected) check.innerHTML = CHECK;
    const name = el('span', 'mp-option-name', displayName(m));
    name.title = m.id;
    row.append(check, name);
    const price = priceNode(m);
    if (price) row.appendChild(price);

    rows.push(row);
    return row;
  }

  function paintActive(scrollIntoView = true) {
    rows.forEach((r, i) => r.classList.toggle('active', i === activeIndex));
    const row = rows[activeIndex];
    if (row) {
      search.setAttribute('aria-activedescendant', row.id);
      if (scrollIntoView) revealRow(row, 'nearest');
    } else {
      search.removeAttribute('aria-activedescendant');
    }
  }

  /**
   * Scrolls the list, and only the list, to a row. scrollIntoView would also
   * scroll the popup page or the chat page around the picker.
   */
  function revealRow(row, mode) {
    const top = row.offsetTop - list.offsetTop;
    const bottom = top + row.offsetHeight;
    if (mode === 'center') {
      list.scrollTop = top - (list.clientHeight - row.offsetHeight) / 2;
    } else if (top < list.scrollTop) {
      list.scrollTop = top;
    } else if (bottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom - list.clientHeight;
    }
  }

  // ── Open / close / choose ──

  function setOpen(next) {
    if (open === next) return;
    open = next;
    pop.hidden = !next;
    root.classList.toggle('open', next);
    trigger.setAttribute('aria-expanded', String(next));
    if (next) {
      // Float upward when the list would run off the bottom of the screen and
      // there is more room above. The inline (popup) variant always grows down.
      if (!inline) {
        const rect = trigger.getBoundingClientRect();
        // The visible box is the scroll area we sit in (the panel body), else the window.
        const box = root.closest('.gs-scroller')?.getBoundingClientRect()
          ?? { top: 0, bottom: doc.defaultView?.innerHeight ?? 0 };
        const below = box.bottom - rect.bottom;
        const above = rect.top - box.top;
        const up = below < POP_HEIGHT && above > below;
        root.classList.toggle('mp--up', up);
        // Shrink the list rather than let the box clip the search field.
        const room = (up ? above : below) - POP_CHROME;
        list.style.maxHeight = `${Math.max(MIN_LIST, Math.min(MAX_LIST, room))}px`;
      }
      search.value = '';
      renderList();
      scroll ??= enhanceScroll(list);
      scroll.update();
      if (rows[activeIndex]) revealRow(rows[activeIndex], 'center');
      search.focus({ preventScroll: true });
    }
  }

  function choose(id) {
    const clean = sanitizeModel(id);
    setOpen(false);
    trigger.focus();
    if (clean === selected) return;
    selected = clean;
    renderTrigger();
    onChange?.(clean);
  }

  trigger.addEventListener('click', () => setOpen(!open));

  list.addEventListener('click', event => {
    const row = event.target.closest?.('.mp-option');
    if (row) choose(row.dataset.id);
  });

  list.addEventListener('pointermove', event => {
    const row = event.target.closest?.('.mp-option');
    if (!row) return;
    const i = Number(row.dataset.index);
    if (i !== activeIndex) { activeIndex = i; paintActive(false); }
  });

  search.addEventListener('input', renderList);

  root.addEventListener('keydown', event => {
    if (!open) {
      if (event.target === trigger && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        setOpen(true);
      }
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        activeIndex = Math.min(rows.length - 1, activeIndex + 1);
        paintActive();
        break;
      case 'ArrowUp':
        event.preventDefault();
        activeIndex = Math.max(0, activeIndex - 1);
        paintActive();
        break;
      case 'Enter':
        event.preventDefault();
        if (rows[activeIndex]) choose(rows[activeIndex].dataset.id);
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        trigger.focus();
        break;
      case 'Tab':
        setOpen(false);
        break;
    }
  });

  // Close on any press outside. composedPath() sees through the panel's shadow
  // root, where event.target would be retargeted to the host.
  const onOutside = (event) => {
    if (open && !event.composedPath().includes(root)) setOpen(false);
  };
  doc.addEventListener('pointerdown', onOutside, true);

  renderTrigger();

  return {
    el: root,
    get value() { return selected; },
    /** @param {ModelInfo[]} next */
    setModels(next) {
      models = Array.isArray(next) ? next : [];
      renderTrigger();
      if (open) renderList();
    },
    /** @param {string} id */
    setValue(id) {
      selected = sanitizeModel(id);
      renderTrigger();
      if (open) renderList();
    },
    destroy() {
      doc.removeEventListener('pointerdown', onOutside, true);
      scroll?.destroy();
      root.remove();
    },
  };
}

// ── Styles ───────────────────────────────────────────────────────────────────

/** Picker styles, written only against --rp-* tokens. */
export const MODEL_PICKER_CSS = /* css */`
  .mp { position: relative; }

  .mp-trigger {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 10px 9px 12px;
    border-radius: var(--rp-radius-sm, 8px);
    border: 1px solid var(--rp-border);
    background: var(--rp-surface);
    color: var(--rp-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: border-color .15s ease, background-color .15s ease, box-shadow .15s ease;
  }
  .mp-trigger:hover { border-color: var(--rp-border-strong); }
  .mp-trigger:focus-visible,
  .mp.open .mp-trigger {
    outline: none;
    border-color: var(--rp-accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--rp-accent) 18%, transparent);
  }

  .mp-trigger-text { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; }
  .mp-trigger-name {
    flex: 1; min-width: 0;
    font-size: 13px; font-weight: 600;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .mp-trigger-meta { flex-shrink: 0; display: flex; }

  .mp-chevron { display: flex; color: var(--rp-muted); transition: transform .18s ease; }
  .mp.open .mp-chevron { transform: rotate(180deg); }
  .mp svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }

  .mp-pop {
    position: absolute;
    z-index: 40;
    top: calc(100% + 6px);
    left: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    border-radius: 10px;
    border: 1px solid var(--rp-border-strong);
    background: var(--rp-bg);
    box-shadow: 0 14px 36px color-mix(in srgb, #000 45%, transparent);
    overflow: hidden;
  }
  .mp-pop[hidden] { display: none; }
  .mp--inline .mp-pop { position: static; margin-top: 6px; box-shadow: none; }
  .mp--up .mp-pop { top: auto; bottom: calc(100% + 6px); }

  .mp-search {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 12px;
    border-bottom: 1px solid var(--rp-border);
    color: var(--rp-muted);
  }
  .mp-search input {
    flex: 1;
    min-width: 0;
    padding: 10px 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--rp-text);
    font: inherit;
    font-size: 13px;
  }
  .mp-search input::placeholder { color: var(--rp-dim); }

  .mp-list { max-height: 252px; padding: 4px; }

  .mp-group {
    padding: 10px 8px 4px;
    font-size: 11px;
    font-weight: 600;
    color: var(--rp-dim);
  }

  .mp-option {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 8px;
    border-radius: 6px;
    font-size: 13px;
    color: var(--rp-text);
    cursor: pointer;
  }
  .mp-option.active { background: color-mix(in srgb, var(--rp-text) 8%, transparent); }
  .mp-option[aria-selected="true"] { color: var(--rp-accent); font-weight: 600; }

  .mp-check { width: 15px; flex-shrink: 0; display: flex; color: var(--rp-accent); }
  .mp-option-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .mp-price {
    flex-shrink: 0;
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    color: var(--rp-muted);
    font-weight: 500;
  }

  .mp-tag {
    flex-shrink: 0;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: .2px;
  }
  .mp-tag-free {
    color: var(--rp-success);
    background: color-mix(in srgb, var(--rp-success) 14%, transparent);
  }

  .mp-empty { padding: 18px 8px; text-align: center; font-size: 12.5px; color: var(--rp-muted); }

  .mp-foot {
    padding: 7px 12px;
    border-top: 1px solid var(--rp-border);
    font-size: 11px;
    color: var(--rp-dim);
  }
`;
