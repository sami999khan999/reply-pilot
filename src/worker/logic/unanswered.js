/**
 * The messages others have sent since the user last spoke, oldest first. Empty
 * when the user had the last word.
 *
 * @param {import('../../content/adapters/base.js').Message[]} messages oldest first
 */
export function sinceMyLast(messages) {
  return messages.slice(messages.findLastIndex(m => m.isMe) + 1);
}
