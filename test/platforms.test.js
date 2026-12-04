import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium, SKIP_BROWSER } from './helpers/playwright.js';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { FIXTURES } from './fixtures/platforms.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The adapters are DOM code, so they are exercised in a real browser against
 * fixtures shaped like each app's markup. A stub DOM would only prove the stub
 * matches our assumptions.
 */
let browser;
let page;

test.before(async () => {
  if (SKIP_BROWSER) return;
  browser = await chromium.launch({ args: ['--no-sandbox'] });
  page = await browser.newPage();

  // Serve the extension's own modules at whatever origin the fixture needs, so
  // relative imports resolve exactly as they do in the packaged extension.
  await page.route('**/src/**', async (route, req) => {
    const path = new URL(req.url()).pathname;
    route.fulfill({ contentType: 'text/javascript', body: await readFile(join(ROOT, path), 'utf8') });
  });
});

test.after(async () => { await browser?.close(); });

/**
 * Loads a fixture at its real URL and scrapes it through the detector, exactly
 * as the content script would.
 */
async function scrape(key) {
  const fixture = FIXTURES[key];
  await page.route(fixture.url, route =>
    route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body>${fixture.html}</body></html>` }));
  await page.goto(fixture.url);

  return page.evaluate(async () => {
    const { detect } = await import('/src/content/detector.js');
    const detected = detect(window.location);
    if (!detected) return { detected: false };

    const { adapter, platform } = detected;
    const scrollBefore = document.scrollingElement.scrollTop;
    const messages = await adapter.scrapeMessages({ maxMessages: 50 });

    return {
      detected: true,
      platform: platform.id,
      accent: platform.accent,
      chatOpen: adapter.isChatOpen(),
      isGroup: adapter.isGroupChat(),
      myName: adapter.getMyName(),
      signature: adapter.chatSignature(),
      stableTimestamps: adapter.hasStableTimestamps,
      composer: !!adapter.getComposerBox(),
      messages,
      scrollUnchanged: document.scrollingElement.scrollTop === scrollBefore,
    };
  });
}

for (const [key, fixture] of Object.entries(FIXTURES)) {
  test(`${key}: reads the conversation`, { skip: SKIP_BROWSER }, async () => {
    const result = await scrape(key);

    assert.ok(result.detected, `${key} was not detected`);
    assert.ok(result.chatOpen, `${key} did not report an open chat`);
    assert.ok(result.composer, `${key} did not find a composer`);
    assert.ok(result.scrollUnchanged, `${key} scrolled the conversation`);

    const { expect } = fixture;
    assert.equal(result.messages.length, expect.count, `${key} message count`);

    if (expect.senders) {
      assert.deepEqual(result.messages.map(m => m.sender), expect.senders, `${key} senders`);
    }
    if (expect.mine) {
      assert.deepEqual(result.messages.map(m => m.isMe), expect.mine, `${key} direction`);
    }
    if (expect.myName) {
      assert.equal(result.myName, expect.myName, `${key} my name`);
    }
    if (expect.isGroup !== undefined) {
      assert.equal(result.isGroup, expect.isGroup, `${key} group detection`);
    }
    if (expect.stableTimestamps !== undefined) {
      assert.equal(result.stableTimestamps, expect.stableTimestamps, `${key} timestamp stability`);
    }
    if (expect.firstTs !== undefined) {
      assert.equal(result.messages[0].ts, expect.firstTs, `${key} first timestamp`);
    }
    if (expect.lastText) {
      assert.equal(result.messages.at(-1).text, expect.lastText, `${key} last message text`);
    }
    if (expect.lastQuote) {
      assert.equal(result.messages.at(-1).quotedText, expect.lastQuote, `${key} quoted text`);
    }
  });
}

test('every message carries the fields the pipeline needs', { skip: SKIP_BROWSER }, async () => {
  const { messages } = await scrape('whatsapp');
  for (const m of messages) {
    assert.equal(typeof m.id, 'string');
    assert.ok(m.id.length > 0);
    assert.equal(typeof m.sender, 'string');
    assert.equal(typeof m.isMe, 'boolean');
    assert.equal(typeof m.text, 'string');
    assert.ok(Number.isFinite(m.ts), 'timestamp is a number');
    assert.equal(typeof m.isGroup, 'boolean');
    assert.equal(typeof m.mentionsMe, 'boolean');
  }
});

test('message ids are stable across repeated scrapes', { skip: SKIP_BROWSER }, async () => {
  // The cache dedupes on id, so an unstable id would multiply history.
  const first = await scrape('whatsapp');
  const second = await scrape('whatsapp');
  assert.deepEqual(first.messages.map(m => m.id), second.messages.map(m => m.id));
});

test('an unsupported site is not detected at all', { skip: SKIP_BROWSER }, async () => {
  await page.route('https://example.com/', route =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body><p>hello</p>' }));
  await page.goto('https://example.com/');

  const detected = await page.evaluate(async () => {
    const { detect } = await import('/src/content/detector.js');
    return detect(window.location) !== null;
  });
  assert.equal(detected, false);
});

test('a message is never paired with its own wrapper row', { skip: SKIP_BROWSER }, async () => {
  // WhatsApp wraps every message in div[role="row"], which is also one of the
  // structural fallbacks. Pooling the two selectors matched both and walked
  // twice the nodes; on other platforms it can yield the same message twice.
  const result = await scrape('whatsapp');

  const texts = result.messages.map(m => m.text);
  assert.equal(new Set(texts).size, texts.length, 'no duplicated messages');
  assert.equal(result.messages.length, 3);
});

test('a redesign falls through to structural detection rather than breaking', { skip: SKIP_BROWSER }, async () => {
  // The `redesigned` fixture is Telegram's URL with none of Telegram's markup.
  // Every selector slot has to degrade to the ARIA-based fallback.
  const result = await scrape('redesigned');
  assert.equal(result.platform, 'telegram');
  assert.ok(result.chatOpen);
  assert.equal(result.messages.length, 2);
});

// ── WhatsApp, where the address never changes between chats ──────────────────

const waRow = (out, pre, text) => `<div role="row"><div class="message-${out ? 'out' : 'in'}">
  <div data-pre-plain-text="[${pre}: "><span class="selectable-text">${text}</span></div></div></div>`;
const waChat = (name, rows, presence = 'online') => `<div id="main">
  <header><span dir="auto">${name}</span><span title="${presence}">${presence}</span></header>
  <div role="application">${rows.join('')}</div>
  <footer><div contenteditable="true" data-tab="10"></div></footer></div>`;

/** Opens a blank WhatsApp page and runs `fn` there with `arg`. */
async function inWhatsApp(fn, arg) {
  const url = 'https://web.whatsapp.com/blank';
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
  await page.goto(url);
  return page.evaluate(fn, arg);
}

test('near-identical messages in the same minute are all kept', { skip: SKIP_BROWSER }, async () => {
  const link = 'https://a-rather-long-host-name-for-a-site.example.com/';
  const html = waChat('Rafi', [
    waRow(false, '2:16 PM, 12/4/2026] Rafi', 'Ok'),
    waRow(true, '2:16 PM, 12/4/2026] Sami', link + 'one'),
    waRow(true, '2:16 PM, 12/4/2026] Sami', link + 'two'),
    waRow(false, '2:16 PM, 12/4/2026] Rafi', 'Ok'),
  ]);
  const texts = await inWhatsApp(async (h) => {
    document.body.innerHTML = h;
    const { detect } = await import('/src/content/detector.js');
    return detect(location).adapter.scrapeSync(50).map(m => m.text);
  }, html);
  assert.deepEqual(texts, ['Ok', link + 'one', link + 'two', 'Ok']);
});

test('an edited message is read again', { skip: SKIP_BROWSER }, async () => {
  const html = waChat('Rafi', [waRow(false, '2:16 PM, 12/4/2026] Rafi', 'at four')]);
  const text = await inWhatsApp(async (h) => {
    document.body.innerHTML = h;
    const { detect } = await import('/src/content/detector.js');
    const { adapter } = detect(location);
    adapter.scrapeSync(50);
    document.querySelector('.selectable-text').textContent = 'at five';
    return adapter.scrapeSync(50)[0].text;
  }, html);
  assert.equal(text, 'at five');
});

test('switching chats is noticed without a URL change, and presence is not a switch', { skip: SKIP_BROWSER }, async () => {
  const row = [waRow(false, '2:16 PM, 12/4/2026] Rafi', 'hi')];
  const counts = await inWhatsApp(async (pages) => {
    const { detect } = await import('/src/content/detector.js');
    const { createLifecycle } = await import('/src/content/lifecycle.js');
    const { adapter } = detect(location);
    let navigations = 0;
    document.body.innerHTML = pages[0];
    const life = createLifecycle({
      isChatOpen: () => adapter.isChatOpen(), chatKey: () => adapter.chatKey(),
      onChatStateChange() {}, onNavigate() { navigations++; adapter.invalidate(); },
    });
    const out = [navigations];
    for (const html of pages.slice(1)) {
      document.body.innerHTML = html;
      life.tick();
      out.push(navigations);
    }
    life.destroy();
    return out;
  }, [waChat('Rafi', row), waChat('Rafi', row, 'typing…'), '', waChat('Nadia', row)]);
  assert.deepEqual(counts, [0, 0, 0, 1]);
});

test('WhatsApp dates are read in the order the locale writes them', async () => {
  const { toTimestamp } = await import('../src/content/adapters/whatsapp.js');
  const at = (...args) => new Date(...args).getTime();
  assert.equal(toTimestamp('2:15 PM', '12/3/2026', false), at(2026, 11, 3, 14, 15));
  assert.equal(toTimestamp('14:15', '3/12/2026', true), at(2026, 11, 3, 14, 15));
  assert.equal(toTimestamp('12:05 am', '13/12/2026', false), at(2026, 11, 13, 0, 5), 'only a day can be 13');
  assert.equal(toTimestamp('14:15', '12/13/2026', true), at(2026, 11, 13, 14, 15));
  assert.equal(toTimestamp('14:15', '2026-12-03', true), at(2026, 11, 3, 14, 15));
  assert.equal(toTimestamp('soon', 'today', true), null);
});

test('a chat still opening is waited for', { skip: SKIP_BROWSER }, async () => {
  const count = await inWhatsApp(async ([empty, full]) => {
    document.body.innerHTML = empty;
    const { detect } = await import('/src/content/detector.js');
    const { createMessageCache } = await import('/src/content/logic/messageCache.js');
    const cache = createMessageCache({ adapter: detect(location).adapter, capacity: 60 });
    setTimeout(() => { document.body.innerHTML = full; }, 300);
    await cache.loadOlder(20, () => false);
    return cache.read(20).available;
  }, [waChat('Rafi', []), waChat('Rafi', [waRow(false, '2:16 PM, 12/4/2026] Rafi', 'hi')])]);
  assert.equal(count, 1);
});

test('older messages are loaded when too few are rendered, and the view is restored', { skip: SKIP_BROWSER }, async () => {
  const rows = Array.from({ length: 30 }, (_, i) =>
    waRow(false, `2:${String(10 + i)} PM, 12/4/2026] Rafi`, `message ${i}`).replace('<div role="row"', '<div style="height:60px" role="row"'));
  const result = await inWhatsApp(async ([html, all]) => {
    document.body.innerHTML = html;
    const list = document.querySelector('[role="application"]');
    list.style.cssText = 'height:200px;overflow-y:auto;overflow-anchor:none';
    let shown = 5;
    list.addEventListener('scroll', () => {
      if (list.scrollTop > 0 || shown >= all.length) return;
      setTimeout(() => { // the app renders another batch, as WhatsApp does
        shown = Math.min(all.length, shown + 8);
        list.innerHTML = all.slice(-shown).join('');
      }, 50);
    });
    list.scrollTop = list.scrollHeight;

    const { detect } = await import('/src/content/detector.js');
    const { createMessageCache } = await import('/src/content/logic/messageCache.js');
    const cache = createMessageCache({ adapter: detect(location).adapter, capacity: 60 });
    const before = cache.read(20).available;
    await cache.loadOlder(20, () => false);
    const { messages } = cache.read(20);
    const atBottom = Math.abs(list.scrollHeight - list.scrollTop - list.clientHeight) < 2;
    await cache.loadOlder(60, () => false); // more than exist: must give up, not hang
    return { before, texts: messages.map(m => m.text), atBottom, all: cache.read(60).available };
  }, [waChat('Rafi', rows.slice(-5)), rows]);

  assert.equal(result.before, 5);
  assert.deepEqual(result.texts, Array.from({ length: 20 }, (_, i) => `message ${i + 10}`));
  assert.ok(result.atBottom, 'the conversation is back where it was');
  assert.equal(result.all, 30);
});
