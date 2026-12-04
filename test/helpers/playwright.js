/**
 * Finds Playwright for the browser-driven tests, without making it a project
 * dependency. Tries, in order: $PLAYWRIGHT_MODULE (a path to playwright's
 * index.mjs), a normal `playwright` install, then the path the tests used to
 * hard-code. When none loads, the browser tests are skipped with a reason
 * instead of failing the whole run.
 */

const CANDIDATES = [
  process.env.PLAYWRIGHT_MODULE,
  'playwright',
  '/opt/node22/lib/node_modules/playwright/index.mjs',
].filter(Boolean);

let chromium = null;
for (const candidate of CANDIDATES) {
  try {
    chromium = (await import(candidate)).chromium ?? null;
    if (chromium) break;
  } catch { /* try the next one */ }
}

export { chromium };

/** Why the browser tests are skipped, or false when they can run. */
export const SKIP_BROWSER = chromium
  ? false
  : 'Playwright not found: install it (npm i -g playwright) or set PLAYWRIGHT_MODULE to its index.mjs';
