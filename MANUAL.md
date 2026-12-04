# Reply Pilot — Manual

Everything the [README](README.md) leaves out.

- [Setup](#setup)
- [Supported platforms](#supported-platforms)
- [Privacy & key security](#privacy--key-security)
- [Architecture](#architecture)
- [Adding a platform](#adding-a-platform)
- [Theming](#theming)
- [Performance notes](#performance-notes)
- [Development](#development)
- [Known limitations](#known-limitations)

---

## Setup

1. **Load the extension.** Open `chrome://extensions`, turn on **Developer mode**,
   click **Load unpacked** and pick this repo's `release/` folder. Needs Chrome
   138+ on desktop.
2. **Add an OpenRouter key.** Create one at <https://openrouter.ai/keys> (a
   credit limit on the key is a good idea). Click the Reply Pilot toolbar icon,
   paste it and press **Save**. It is checked with OpenRouter first and only
   saved if it works.
3. **Pick a model** in the same popup. It is the default for every chat; the
   panel's launch screen can override it per generate. Models marked **Free**
   cost nothing; the others show their price per million tokens, input / output.
4. **Use it.** Open a chat on a supported site, click the floating button in
   the bottom-right corner (drag it to move it), then **Generate replies**. **Insert** puts a reply
   into the compose box; **Copy** copies it.

---

## Supported platforms

| Platform | Where |
|---|---|
| WhatsApp | `web.whatsapp.com` |
| Messenger | `messenger.com`, `facebook.com/messages` |
| Instagram DMs | `instagram.com/direct` |
| Telegram | `web.telegram.org` |
| Discord | `discord.com/channels` |
| Slack | `app.slack.com` |
| X | `x.com/messages`, `twitter.com/messages` |
| LinkedIn | `linkedin.com/messaging` |
| Google Chat | `chat.google.com`, `mail.google.com/chat` |

Adding one is a config entry in `src/content/adapters/platforms.js` — selectors
plus a direction strategy — not a new adapter class. See [Adding a platform](#adding-a-platform).

**A caveat worth stating plainly:** WhatsApp and Messenger are the two that have
been exercised most. The other configs are written from each app's known markup
but have not been verified against the live sites, and these apps change their
DOM without notice. When one drifts, the panel degrades rather than breaking —
see [Resilience](#resilience) — and the fix is a one-line selector change in that config.

---

## Privacy & key security

- **What is sent:** when you press Generate, the recent messages of the open chat (up to the count you set) go to OpenRouter and the model provider you picked. Nothing is sent otherwise.
- **The API key** is stored only in the extension's own IndexedDB, encrypted with AES-GCM under a non-extractable key. Chat pages (and the content scripts running on them) cannot read it; key management messages are accepted from the popup only; no message ever returns the key, only its last 4 characters. Extension pages are locked by CSP to `script-src 'self'` and `connect-src https://openrouter.ai`.
- **Only settings** (message count, reply count, model) are stored in `chrome.storage` — never message content or the key.
- No analytics, no telemetry.

---

## Architecture

```
Content Script (chat page)
  ├── loader.js           — classic-script stub that imports the module graph
  ├── detector.js         — match the URL to a platform, build its adapter
  ├── lifecycle.js        — the only recurring timer; stops when the tab hides
  ├── dom/query.js        — element resolution cached until the node detaches
  ├── adapters/
  │   ├── platforms.js    — one config per chat app, plus a structural fallback
  │   ├── generic.js      — the scraping engine every platform is driven by
  │   └── whatsapp.js     — the one subclass, for data-pre-plain-text
  ├── logic/
  │   ├── scrape.js       — layout-free text reading and bounded tree walks
  │   ├── messageCache.js — banks history as the app renders it, loads more if short
  │   └── composerInsert.js — fire real InputEvents into contenteditable boxes
  ├── ui/ (Shadow DOM)
  │   ├── mount.js        — shadow host; the panel is built on first open
  │   ├── theme.js        — read the host site's colours, derive the palette
  │   ├── fab.js          — floating button
  │   ├── panel.js        — slide-in panel, delegated events, all states
  │   └── panel.css.js    — token-driven CSS adopted into the shadow root
  └── orchestrator.js     — wires all the above together

Service Worker
  ├── logic/
  │   ├── classifier.js   — heuristic "do I need to reply?" rules
  │   └── rootFinder.js   — find broadcast root in group announcement threads
  ├── ai/
  │   ├── keyStore.js     — encrypted API-key storage (worker only)
  │   ├── openrouter.js   — the only code that calls OpenRouter
  │   ├── promptSession.js — per-conversation message history
  │   ├── summarizer.js   — local condensation of over-budget history
  │   ├── budget.js       — token counting + windowing
  │   └── prompts.js      — system prompt, schema, payload builder
  └── service-worker.js   — message router, abort handling, retained context

Popup (toolbar)
  └── popup/              — key, default model, messages to read

Shared
  ├── settings.js         — user preferences (chrome.storage.sync), incl. model
  ├── models.js           — the model dropdown (search, prices, Free tags), popup + panel
  ├── scroll.js           — glass-scroll on every `.scroll` element
  ├── vendor/glass-scroll — glass-scroll/core from npm, unchanged (MIT)
  ├── text.js             — message-text normalization and similarity
  └── color.js            — colour maths behind the theme matching
```

Classification and root-finding run in the service worker, not the content
script: they are pure functions over the message array that crosses to the
worker anyway, and running them on the chat page's main thread only blocked it.

---

## Adding a platform

Add a config to `src/content/adapters/platforms.js` and a match to
`manifest.json`. No new class — `generic.js` is the engine for all of them.

```js
{
  id: 'example',
  label: 'Example',
  accent: '#5b7cfa',            // the site's brand colour; the panel picks it up
  matches: (url) => url.hostname === 'chat.example.com',
  list: ['.message-scroller'],  // ordered most-specific first
  composer: ['.composer[contenteditable="true"]'],
  header: ['.thread-header'],
  row: ['.message'],
  text: ['.message-body'],
  direction: ['class'],
  directionClass: { out: ['is-mine'], in: ['is-theirs'] },
}
```

**Direction strategies** decide "is this message mine?", and a config lists them
in preference order:

| Strategy | How | Used by |
|---|---|---|
| `class` | an outgoing/incoming class token on the bubble | WhatsApp, Telegram |
| `aria` | the row's own label, e.g. "You sent …" | Messenger, Instagram |
| `sender` | compare the displayed name to the signed-in user | Discord, Slack, LinkedIn |
| `align` | where the bubble sits in its row | X, and as a last resort |

`align` is the only one that reads layout, and it is batched across every row in
a single pass rather than measured per row.

### Resilience

Every selector list falls through to a structural fallback built on ARIA roles
(`GENERIC` in the same file). A config that goes stale after a redesign degrades
to that rather than breaking outright — there is a test covering exactly this
case. So the first thing to try when a platform misbehaves is tightening its
selectors; the fallback is what keeps it partly working meanwhile.

---

## Theming

The panel has no palette of its own. On mount it reads the background behind the
message list and the text colour drawn on it, and derives everything —
surfaces, borders, muted text, shadows — from those two colours plus the
platform's brand accent. Dark surfaces elevate toward white and light surfaces
toward black, which is the same relationship these apps use for their own cards
and hover states.

Legibility is enforced rather than hoped for. A brand colour is usually chosen
to sit on white and can vanish on a dark surface — Slack's aubergine is 1.7:1 on
black — so accents are walked toward contrast in small steps and stop at the
first shade that clears the bar, keeping the hue. Body, muted and dim text all
hold to 4.5:1 against whatever background the host turns out to have.

It follows the host when the user switches theme, via the OS colour-scheme media
query plus an attribute-filtered observer on `<html>`. Computed styles are read
on mount, on chat open, and on an actual theme change — never on a timer.

Classification and root-finding run in the service worker, not the content
script: they are pure functions over the message array that crosses to the
worker anyway, and running them on the chat page's main thread only blocked it.

---

## Performance notes

The extension is built to cost nothing while you are not using it, and to keep
its work off the chat page's main thread when you are.

- **No DOM observers on the page body.** SPA navigation and chat-open state are
  covered by one 1.5s ticker that stops while the tab is in the background.
- **Nothing forces layout during a scrape.** No `innerText`, and no per-row
  `getBoundingClientRect()`; message text is read from the node tree instead.
- **Scraping is proportional to what you asked for**, not to how much history
  the app has rendered — rows are walked from the newest and parsing stops at
  the limit. A 20-message read of a 40-row thread measures around 2ms.
- **The conversation is scrolled only when it must be.** Older history is banked
  passively as the app renders it. If that falls short when you press Generate,
  the chat is scrolled up a few times to load more, then put back.
- **Replies survive closing the panel.** Each chat keeps its last replies, in the
  page's memory only, until the tab is reloaded.
- **Generation can be cancelled.** Closing the panel aborts the model call and
  releases the worker's keep-alive.
- **Theme detection is not a loop.** Computed styles are read on mount and on an
  actual theme change, behind an attribute-filtered observer on `<html>` that
  never descends into the document.

---

## Development

No bundler and no dependencies. `release/` is the folder Chrome loads; it is a
plain copy of `manifest.json`, `icons/` and `src/`, committed so any machine
can load it without building.

```sh
npm test         # node --test — covers the pure logic
node build.js    # refresh release/ after a change, and commit it
```

The icon's source is `icons/icon.svg` (and `icons/icon16.svg`, simplified for
the toolbar size). To re-render the PNGs:

```sh
rsvg-convert -w 128 -h 128 icons/icon.svg   -o icons/icon128.png
rsvg-convert -w 48  -h 48  icons/icon.svg   -o icons/icon48.png
rsvg-convert -w 16  -h 16  icons/icon16.svg -o icons/icon16.png
```

---

## Known limitations

- **DOM changes break scraping** — adapters are isolated; breakage shows "couldn't read messages" rather than failing silently. Update the adapter selectors if WhatsApp/Messenger updates their markup.
- **Cost and latency depend on the model** — pick a fast, cheap model for everyday replies; reasoning models are asked for low effort but can still be slow.
- **Selector drift** — WhatsApp and Messenger are the best-exercised. The other seven configs are written from each app's known markup but unverified against the live sites, and these apps change their DOM without notice. Failures degrade to structural detection rather than breaking; the fix is a selector in `platforms.js`.
- **Left-aligned platforms need to know your name** — Discord, Slack, LinkedIn and Google Chat have no visual in/out distinction, so "is this mine?" comes from comparing the displayed sender to the signed-in user. If the app hides that name, direction falls back to layout position, which those apps do not vary.
- **History depth is bounded by what the app renders.** No platform exposes an API for older messages. Reply Pilot scrolls up a few times to load them where messages carry a real date (WhatsApp among them); elsewhere, scroll up yourself and it will pick them up.
