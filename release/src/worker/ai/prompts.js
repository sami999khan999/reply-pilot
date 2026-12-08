/**
 * prompts.js — System prompt, JSON schema, and payload builder.
 */

export const SYSTEM_PROMPT = `You are a chat reply assistant. Your job is to draft short, natural replies on behalf of the user.

Reading the conversation:
- Messages are listed oldest first; the last line is the newest.
- Each message starts a line with its sender's tag; a message's further lines are indented under it.
- Lines tagged [Me] were written by the user. Every other line was written by someone else, tagged with their name.
- "(replying to: ...)" shows the earlier message that line answers.
- Draft what the user would send next, to the others. Never answer the user's own messages.
- Respond to what others said after the last [Me] line. Earlier messages are context, and usually already answered.
- A question or request aimed at the user (by name, by replying to the user, or in a direct chat) matters most. Replies must answer it.
- Each reply must make sense as the very next message in this chat.
- People often write other languages in Latin letters (e.g. Banglish, Hinglish), with loose spelling and capitalization. Work out the meaning before anything else; a capitalized word is not necessarily a name.
- Say only what the messages say. Never guess what a link, an emoji, or an unclear message is about.

Rules:
- Match the conversation's language, script, tone, and formality exactly, using wording a native speaker would really send.
- Every reply uses the chat's register. Vary the replies by what they say (a different answer, angle or level of detail), never by switching to a register the chat does not use.
- Lines like "--- Yesterday ---" mark when the messages below them were sent. Take time into account: an old message may already be stale.
- Prefer 1–2 sentences per reply. Never exceed 3 sentences.
- Never invent facts, names, or details not present in the conversation.
- Do not add pleasantries or filler unless the conversation's register calls for them.
- Output ONLY valid JSON — no extra commentary, no markdown fences. Unless told otherwise, in this shape:
{"needsReply": true or false, "reason": "...", "summary": "...", "replies": ["...", "..."]}`;

/**
 * JSON schema for the model's response constraint.
 * @param {number} [replyCount] how many reply options to ask for
 * @param {boolean} [forceReply] require them even when no reply is needed
 */
export function buildResponseSchema(replyCount = 3, forceReply = false) {
  const n = Math.max(1, Math.round(replyCount));
  return {
    type: 'object',
    properties: {
      needsReply: { type: 'boolean' },
      reason: { type: 'string' },
      summary: { type: 'string' },
      replies: {
        type: 'array',
        items: { type: 'string' },
        minItems: forceReply ? n : 0, // none when no reply is needed
        maxItems: n,
      },
    },
    required: ['needsReply', 'reason', 'summary', 'replies'],
  };
}

/**
 * Builds the user-turn payload sent to the model.
 *
 * @param {{
 *   conversationType: 'group' | 'direct',
 *   myName: string,
 *   olderSummary: string,
 *   rootMessageText: string,
 *   ackSamples: string[],
 *   recentRaw: string,
 *   replyCount?: number,
 *   referenceNote?: string,
 *   excludeReplies?: string[],
 *   forceReply?: boolean,
 * }} opts
 * @returns {string}
 */
export function buildPayload({
  conversationType,
  myName,
  olderSummary,
  rootMessageText,
  ackSamples,
  recentRaw,
  replyCount = 3,
  referenceNote = '',
  excludeReplies = [],
  forceReply = false,
}) {
  const n = Math.max(1, Math.round(replyCount));
  const parts = [
    `CONVERSATION TYPE: ${conversationType}`,
    `MY NAME: ${myName}`,
  ];

  if (olderSummary) {
    parts.push(`OLDER CONTEXT (summarized):\n${olderSummary}`);
  }

  if (rootMessageText) {
    parts.push(
      `ANNOUNCEMENT SEVERAL PEOPLE RESPONDED TO (respond to it unless I already did, ` +
      `or a newer message asks me something):\n${rootMessageText}`
    );
  }

  if (ackSamples.length > 0) {
    parts.push(`HOW OTHERS RESPONDED TO IT (match this register if I respond to it):\n${ackSamples.join('\n')}`);
  }

  parts.push(`RECENT MESSAGES (oldest first, newest last):\n${recentRaw}`);

  if (referenceNote) {
    parts.push(
      `USER'S INSTRUCTIONS FOR THE REPLIES (follow these closely):\n${referenceNote}`
    );
  }

  if (excludeReplies.length > 0) {
    parts.push(
      `DO NOT REPEAT THESE ALREADY-SUGGESTED REPLIES (produce fresh, different ones):\n` +
      excludeReplies.map(r => `- ${r}`).join('\n')
    );
  }

  parts.push(
    `TASK: ` +
    (forceReply
      ? `I want to send a message now, so set needsReply to true. `
      : `Decide needsReply: is anyone waiting on an answer from me? A bare acknowledgement ` +
        `("ok", "thanks") of something I said needs none. If needsReply is false, return an empty replies array. `) +
    `Give the reason for that decision in one short sentence, addressing me as "you". ` +
    `Write a 1-sentence summary of the conversation that covers the latest messages. ` +
    `${forceReply ? 'Produce' : 'If needsReply is true, produce'} exactly ${n} reply option${n === 1 ? '' : 's'} I could send` +
    `${n > 1 ? ', each saying something different' : ''}, in the chat's register and matching how I write in the [Me] lines` +
    `${referenceNote ? ' and the user instructions' : ''}. Output only valid JSON.`
  );

  return parts.join('\n\n');
}

/**
 * The follow-up prompt for "Generate N more".
 * @param {number} [replyCount]
 * @param {string} [referenceNote]
 */
export function buildMorePrompt(replyCount = 3, referenceNote = '') {
  const n = Math.max(1, Math.round(replyCount));
  return (
    `Give ${n} different alternative repl${n === 1 ? 'y' : 'ies'}, in the same register as the chat — ` +
    `no repeats of any previous options, nor the same idea reworded` +
    `${referenceNote ? `, still following the user's instructions (${referenceNote})` : ''}. ` +
    `Output only a JSON array of ${n} string${n === 1 ? '' : 's'}.`
  );
}

/**
 * Schema for the generate-more response.
 * @param {number} [replyCount]
 */
export function buildMoreSchema(replyCount = 3) {
  const n = Math.max(1, Math.round(replyCount));
  return {
    type: 'array',
    items: { type: 'string' },
    minItems: n,
    maxItems: n,
  };
}
