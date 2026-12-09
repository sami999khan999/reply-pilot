/**
 * runtime.js — is this page still connected to the extension?
 *
 * Reloading or updating the extension (chrome://extensions, Load unpacked,
 * an auto-update) orphans the content script already running in open tabs:
 * `chrome.runtime` goes undefined (or loses its `id`), and every message to
 * the worker throws "Cannot read properties of undefined (reading
 * 'sendMessage')" or "Extension context invalidated". Only reloading the tab
 * brings it back, so say that instead of the raw error.
 */

export const CONTEXT_LOST_TITLE = 'Reply Pilot was updated';
export const CONTEXT_LOST_MESSAGE = 'Reload this page to keep using Reply Pilot.';

/** True once the extension has been reloaded out from under this page. */
export function extensionContextLost() {
  try {
    return !globalThis.chrome?.runtime?.id;
  } catch {
    return true;
  }
}
