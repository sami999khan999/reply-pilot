import { GenericAdapter, findTextElement } from './generic.js';
import { queryFirst } from '../dom/query.js';
import { readText, findAncestorToken } from '../logic/scrape.js';

/**
 * WhatsApp Web is the one platform worth a dedicated parser.
 *
 * `data-pre-plain-text` carries sender, time and date on every message row in a
 * single attribute that has survived years of the app's class-name churn. It
 * gives us a real timestamp — which is what lets the message cache merge scrapes
 * and accumulate history — so the generic row parser is overridden here rather
 * than approximated through config.
 *
 * Everything else — element resolution, the backwards tail walk, the row
 * memoization, the per-chat invariants — comes from GenericAdapter unchanged.
 */
export class WhatsAppAdapter extends GenericAdapter {
  /**
   * @param {Element} row the `[data-pre-plain-text]` element
   * @param {object} ctx
   * @returns {object|null}
   */
  buildRow(row, ctx) {
    const parsed = parsePrePlainText(row.getAttribute('data-pre-plain-text') || '');
    if (!parsed) return null;

    // The bubble carries the direction marker, and scopes the quote and mention
    // lookups so neither has to search the whole row.
    const bubble = findAncestorToken(row, ['message-out', 'message-in']);
    const scope = bubble?.node || row;

    const quoteEl = queryFirst(ctx.quoteSelectors, scope);
    const quotedText = quoteEl ? readText(quoteEl) || undefined : undefined;

    // The quote renders inside the same row, above the message. Reading its text
    // as the message made the model see a reply as a repeat of what it quotes.
    let text = readText(findTextElement(row, ctx.textSelectors, quoteEl) || row);
    if (quotedText && text.startsWith(quotedText)) text = text.slice(quotedText.length).trim();
    if (!text) return null;

    const ts = toTimestamp(parsed.time, parsed.date);
    const isMe = bubble?.token === 'message-out';

    return {
      textEl: row,
      text,
      quotedText,
      sender: parsed.sender,
      directionClass: bubble === null ? null : (isMe ? 'out' : 'in'),
      outgoingAria: null,
      ts,
      // WhatsApp marks mentions structurally, which beats scanning the text.
      mentionsMe: ctx.isGroup && !isMe && mentionsName(scope, ctx.myName),
    };
  }

  /** @param {object} row @param {object} ctx @param {boolean} isMe */
  readMentionsMe(row, ctx, isMe) {
    return isMe ? false : row.mentionsMe === true;
  }

  /**
   * WhatsApp names the sender of every message, so two people other than me is a
   * group even when the header does not say so.
   * @param {import('./base.js').Message[]} [messages]
   */
  isGroupChat(messages = []) {
    return super.isGroupChat() || new Set(messages.filter(m => !m.isMe).map(m => m.sender)).size > 1;
  }
}

// ── Pure helpers ─────────────────────────────────────────────────────────────

/**
 * Parses a value like "[12:01 PM, 7/12/2026] Shohan Sir: ".
 * @param {string} pre
 * @returns {{ time: string, date: string, sender: string }|null}
 */
function parsePrePlainText(pre) {
  const m = pre.match(/^\[(.+?),\s*(.+?)\]\s*(.*?):\s*$/);
  if (!m) return null;
  return { time: m[1].trim(), date: m[2].trim(), sender: m[3].trim() };
}

/**
 * WhatsApp writes dates the way the user's locale does, so "3/12/2026" may be
 * March or December, and `Date.parse` would always say March.
 *
 * @param {string} time e.g. "12:01 PM" or "14:01"
 * @param {string} date e.g. "7/12/2026", "13.12.2026" or "2026-12-13"
 * @returns {number|null} null when unreadable; the row is then ordered by position
 */
export function toTimestamp(time, date, dayFirst = localeIsDayFirst()) {
  const d = (date.match(/\d+/g) || []).map(Number);
  const t = (time.match(/\d+/g) || []).map(Number);
  if (d.length !== 3 || t.length < 2) return null;

  let [a, b, year] = d;
  if (a > 31) [year, a, b] = d; // year first: always year, month, day
  const isDayFirst = d[0] <= 31 && (a > 12 || (b <= 12 && dayFirst));
  const [month, day] = isDayFirst ? [b, a] : [a, b];

  let hour = t[0];
  if (/p\.?\s?m/i.test(time) && hour < 12) hour += 12;
  if (/a\.?\s?m/i.test(time) && hour === 12) hour = 0;

  return new Date(year < 100 ? 2000 + year : year, month - 1, day, hour, t[1]).getTime();
}

/** @returns {boolean} whether the browser's locale writes the day before the month */
function localeIsDayFirst() {
  const order = new Intl.DateTimeFormat(navigator.language).formatToParts().map(p => p.type);
  return order.indexOf('day') < order.indexOf('month');
}

/**
 * @param {Element} scope the message bubble
 * @param {string} myName
 * @returns {boolean}
 */
function mentionsName(scope, myName) {
  const spans = scope.querySelectorAll('[data-mention]');
  if (spans.length === 0) return false;

  const needle = myName.toLowerCase();
  for (let i = 0; i < spans.length; i++) {
    const txt = (spans[i].getAttribute('data-mention') || spans[i].textContent || '').toLowerCase();
    if (txt.includes('@you') || (needle !== 'me' && txt.includes(needle))) return true;
  }
  return false;
}
