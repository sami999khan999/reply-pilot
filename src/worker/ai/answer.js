/**
 * answer.js — Reads what a model sent back into the shape the panel needs.
 *
 * Structured output is a request, not a guarantee: many OpenRouter models (free
 * ones especially) ignore the schema or have it stripped by their provider. What
 * comes back is often close but not exact — fenced, wrapped, chatty, with string
 * booleans or reply objects. Each of those used to fail the whole Generate, so
 * this reads anything that plainly carries an answer, and nothing that does not.
 */

/**
 * Pulls the first JSON value out of a model's text that satisfies `accept`.
 *
 * Tries the whole text, then every balanced {...} or [...] in it, in order. A
 * greedy "first brace to last brace" match broke on any brace in prose after
 * the answer ("let me know if you need {anything}").
 *
 * @param {string} raw
 * @param {(value: any) => boolean} [accept]
 * @returns {any} the value, or undefined
 */
export function extractJSON(raw, accept = () => true) {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;

  const text = raw
    .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
    .replace(/```(?:json)?/gi, '')
    .trim();

  const whole = tryParse(text);
  if (whole !== undefined && accept(whole)) return whole;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c !== '{' && c !== '[') continue;
    const end = matchingClose(text, i);
    if (end === -1) continue;
    const value = tryParse(text.slice(i, end + 1));
    if (value !== undefined && accept(value)) return value;
  }
  return undefined;
}

/**
 * The first-pass answer: verdict, reason, summary and replies.
 * @param {string} raw
 * @param {number} max replies to keep
 * @returns {{ needsReply: boolean|null, reason: string, summary: string, replies: string[] }|null}
 *   null when nothing in the text is an answer; needsReply null when it is missing
 */
export function readAnswer(raw, max) {
  const value = extractJSON(raw, v => findAnswerObject(v) !== null || Array.isArray(v));
  if (value === undefined) return null;

  // A bare array of replies: the model skipped the envelope.
  if (Array.isArray(value)) {
    const replies = readReplies(value, max);
    return replies.length ? { needsReply: null, reason: '', summary: '', replies } : null;
  }

  const obj = findAnswerObject(value);
  return {
    needsReply: toBool(pick(obj, ['needsReply', 'needs_reply', 'needsreply', 'reply_needed', 'replyNeeded'])),
    reason: toText(pick(obj, ['reason', 'why'])),
    summary: toText(pick(obj, ['summary'])),
    replies: readReplies(pick(obj, ['replies', 'reply_options', 'replyOptions', 'options', 'suggestions', 'responses']), max),
  };
}

/**
 * A "generate more" answer: a list of replies, bare or inside an object.
 * @param {string} raw
 * @param {number} max
 * @returns {string[]}
 */
export function readMoreReplies(raw, max) {
  const value = extractJSON(raw, v => Array.isArray(v) || findAnswerObject(v) !== null);
  if (Array.isArray(value)) return readReplies(value, max);
  const obj = value === undefined ? null : findAnswerObject(value);
  return obj ? readReplies(pick(obj, ['replies', 'reply_options', 'replyOptions', 'options', 'suggestions', 'responses']), max) : [];
}

/**
 * Reply texts, cleaned of what models wrap them in, without duplicates.
 * @param {unknown} value
 * @param {number} max
 * @returns {string[]}
 */
export function readReplies(value, max) {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const text = cleanReply(replyText(item));
    const key = replyKey(text);
    if (!text || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * What two replies share when they say the same thing: case, spacing and
 * punctuation aside.
 * @param {string} text
 */
export function replyKey(text) {
  return String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * Strips labels a model puts in front of a reply: the speaker tag the
 * transcript uses ("[Me]: "), "Reply 2: ", a list marker, or enclosing quotes.
 * Without this, Insert typed "[Me]: yes coming" into the chat.
 * @param {string} text
 */
export function cleanReply(text) {
  let s = text.trim();
  for (let pass = 0; pass < 3; pass++) {
    const before = s;
    s = s
      .replace(/^\[(?:me|you)\]\s*:?\s*/i, '')
      .replace(/^(?:me|you)\s*:\s+/i, '')
      .replace(/^(?:reply|option|response)\s*#?\d*\s*(?:\([^)]{1,20}\))?\s*[:.)-]\s*/i, '')
      .replace(/^(?:\d{1,2}[.)]|[-*•])\s+/, '')
      .replace(/^\*\*(?:formal|neutral|casual|friendly)\*\*\s*:?\s*/i, '')
      .trim();
    const quoted = s.match(/^(["“”'])([\s\S]*)(["“”'])$/);
    if (quoted && !/["“”]/.test(quoted[2]) && quoted[2].trim()) s = quoted[2].trim();
    if (s === before) break;
  }
  return s;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function tryParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    // Trailing commas are the most common near-miss.
    const relaxed = text.replace(/,\s*([}\]])/g, '$1');
    if (relaxed === text) return undefined;
    try { return JSON.parse(relaxed); } catch { return undefined; }
  }
}

/** Index of the bracket closing the one at `start`, skipping strings; -1 if none. */
function matchingClose(text, start) {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const ANSWER_KEYS = ['replies', 'reply_options', 'replyOptions', 'options', 'suggestions', 'responses', 'needsReply', 'needs_reply'];

/** The object carrying the answer: the value itself, or one level inside it. */
function findAnswerObject(value) {
  if (!isObject(value)) return null;
  if (ANSWER_KEYS.some(k => k in value)) return value;
  for (const inner of Object.values(value)) {
    if (isObject(inner) && ANSWER_KEYS.some(k => k in inner)) return inner;
  }
  return null;
}

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function pick(obj, keys) {
  for (const k of keys) if (obj[k] !== undefined) return obj[k];
  return undefined;
}

/** @returns {boolean|null} */
function toBool(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    if (/^\s*(true|yes)\s*$/i.test(v)) return true;
    if (/^\s*(false|no)\s*$/i.test(v)) return false;
  }
  return null;
}

function toText(v) {
  return typeof v === 'string' ? v.trim() : '';
}

/** A reply is a string, or an object with its text under a usual key. */
function replyText(item) {
  if (typeof item === 'string') return item;
  if (isObject(item)) {
    for (const k of ['text', 'reply', 'message', 'content', 'value']) {
      if (typeof item[k] === 'string') return item[k];
    }
  }
  return '';
}
