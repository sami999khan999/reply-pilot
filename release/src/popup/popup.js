/**
 * popup.js — Browser-action popup controller.
 *
 * - OpenRouter API key: sent once to the service worker, which verifies it with
 *   OpenRouter and stores it encrypted. The popup never reads it back; it only
 *   learns whether one is set and its last four characters.
 * - Model: persisted to chrome.storage.sync, shared with the in-page panel.
 * - How many messages Reply Pilot reads from the open chat.
 */

import {
  getSettings,
  saveSettings,
  clampMessageCount,
  MESSAGE_COUNT_MIN,
  MESSAGE_COUNT_MAX,
} from '../shared/settings.js';
import { createModelPicker, requestModelList, MODEL_PICKER_CSS } from '../shared/models.js';
import { enhancePageScroll } from '../shared/scroll.js';

const $ = (id) => document.getElementById(id);

// Shared component styles live in JS so the panel's shadow root can use them too.
const style = document.createElement('style');
style.textContent = MODEL_PICKER_CSS;
document.head.appendChild(style);
enhancePageScroll();

// ── Saved indicator ──────────────────────────────────────────────────────────

const savedEl = $('saved');
let savedTimer = null;

function flashSaved() {
  savedEl.classList.add('show');
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => savedEl.classList.remove('show'), 1400);
}

// ── Messages to read ─────────────────────────────────────────────────────────

const range = /** @type {HTMLInputElement} */ ($('count'));
const countValue = $('count-value');
range.min = String(MESSAGE_COUNT_MIN);
range.max = String(MESSAGE_COUNT_MAX);

let countTimer = null;

function paintCount(value) {
  const pct = ((value - MESSAGE_COUNT_MIN) / (MESSAGE_COUNT_MAX - MESSAGE_COUNT_MIN)) * 100;
  range.style.backgroundSize = `${pct}% 100%`;
  countValue.textContent = String(value);
}

range.addEventListener('input', () => {
  const value = clampMessageCount(range.value);
  paintCount(value);
  clearTimeout(countTimer);
  countTimer = setTimeout(async () => {
    await saveSettings({ messageCount: value });
    flashSaved();
  }, 250);
});

// ── API key ──────────────────────────────────────────────────────────────────

const statusEl = $('status');
const keyForm = /** @type {HTMLFormElement} */ ($('key-form'));
const keyInput = /** @type {HTMLInputElement} */ ($('key-input'));
const keySave = /** @type {HTMLButtonElement} */ ($('key-save'));
const keyCancel = $('key-cancel');
const keySet = $('key-set');
const keyHint = $('key-hint');
const keyNote = $('key-note');

const DEFAULT_NOTE = 'Encrypted, and it stays in the extension';
let configured = false;

/** @returns {Promise<any>} */
function worker(type, payload) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ type, payload }, response => {
      if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
      else resolve(response || { ok: false, error: 'No response' });
    });
  });
}

function note(text = DEFAULT_NOTE, tone = '') {
  keyNote.textContent = text;
  keyNote.dataset.tone = tone;
}

/** @param {{ configured: boolean, hint: string }} status */
function showKey(status) {
  configured = status.configured;
  statusEl.dataset.state = configured ? 'ready' : 'missing';
  statusEl.textContent = configured ? 'Ready' : 'No key';
  $('key-get').hidden = configured;
  keyHint.textContent = status.hint || '';
  keySet.hidden = !configured;
  keyForm.hidden = configured;
  keyCancel.hidden = true;
}

function editKey() {
  keySet.hidden = true;
  keyForm.hidden = false;
  keyCancel.hidden = !configured;
  $('key-get').hidden = false;
  note();
  keyInput.focus();
}

keyForm.addEventListener('submit', async event => {
  event.preventDefault();
  const apiKey = keyInput.value.trim();
  if (!apiKey) return;

  keySave.disabled = true;
  keyInput.disabled = true;
  note('Checking with OpenRouter…');

  const response = await worker('SET_API_KEY', { apiKey });

  // Whatever happened, don't leave the key sitting in the field.
  keyInput.value = '';
  keySave.disabled = false;
  keyInput.disabled = false;

  if (response.ok) {
    showKey(response);
    note('Key saved', 'ok');
  } else {
    note(response.error || 'Could not save the key.', 'error');
    keyInput.focus();
  }
});

$('key-change').addEventListener('click', editKey);

keyCancel.addEventListener('click', () => {
  keyInput.value = '';
  showKey({ configured: true, hint: keyHint.textContent });
  note();
});

$('key-remove').addEventListener('click', async () => {
  const response = await worker('CLEAR_API_KEY');
  if (response.ok) {
    showKey(response);
    note('Key removed', 'ok');
  } else {
    note(response.error || 'Could not remove the key.', 'error');
  }
});

// ── Init ─────────────────────────────────────────────────────────────────────

(async function init() {
  const settings = await getSettings();
  range.value = String(settings.messageCount);
  paintCount(settings.messageCount);

  const picker = createModelPicker(document, {
    value: settings.model,
    inline: true,
    onChange: async (model) => {
      await saveSettings({ model });
      flashSaved();
    },
  });
  $('model-slot').appendChild(picker.el);

  const status = await worker('KEY_STATUS');
  showKey(status.ok ? status : { configured: false, hint: '' });

  picker.setModels(await requestModelList());
})();
