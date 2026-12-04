/**
 * summarizer.js — Condenses history that falls outside the raw window.
 *
 * Hosted models have large context windows, so the raw window (see budget.js)
 * now covers every message the user can ask for and this rarely runs. When it
 * does, a cheap local condensation is enough: no extra model call, no extra
 * cost, nothing more sent anywhere.
 */

/**
 * @param {import('../../content/adapters/base.js').Message[]} messages
 * @returns {Promise<string>}
 */
export async function summarizeHistory(messages) {
  if (!messages || messages.length === 0) return '';

  const line = (m) => `${m.isMe ? 'Me' : m.sender}: ${m.text.slice(0, 120)}`;
  if (messages.length <= 6) return messages.map(line).join('\n');

  const head = messages.slice(0, 3).map(line).join('\n');
  const tail = messages.slice(-3).map(line).join('\n');
  return `${head}\n… (${messages.length - 6} earlier messages omitted) …\n${tail}`;
}
