<div align="center">

<img src="icons/icon.svg" width="96" alt="">

# Reply Pilot

**Reply suggestions inside your chat apps, written by the AI model you pick.**

A Chrome extension that reads the open conversation, tells you whether it needs an answer, and drafts replies in the chat's own tone. One click puts a reply in the compose box. Runs on any model on OpenRouter, with your own key.

![Chrome MV3](https://img.shields.io/badge/Chrome-MV3-1a1b26?style=for-the-badge&logo=googlechrome&logoColor=6b8fe0&labelColor=292e42) ![OpenRouter](https://img.shields.io/badge/OpenRouter-any_model-1a1b26?style=for-the-badge&logo=openrouter&logoColor=c0caf5&labelColor=292e42) ![JavaScript](https://img.shields.io/badge/JavaScript-no_deps-1a1b26?style=for-the-badge&logo=javascript&logoColor=e0af68&labelColor=292e42)

[**Features**](#features) &nbsp;·&nbsp; [**Screenshots**](#screenshots) &nbsp;·&nbsp; [**Getting started**](#getting-started) &nbsp;·&nbsp; [**How it works**](#how-it-works) &nbsp;·&nbsp; [**Development**](#development)

</div>

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Features</h3>
<p align="center">Click the floating button in a chat, press Generate replies, pick one.</p>

<table>
  <tr>
    <td width="33%" align="center" valign="top"><b>Reads the chat</b><br><sub>Your messages and theirs, up to the number you set, loading older ones when it has to.</sub></td>
    <td width="33%" align="center" valign="top"><b>Says if you need to reply</b><br><sub>With a reason, so a thread that ended on "ok" doesn't get a reply it doesn't need.</sub></td>
    <td width="33%" align="center" valign="top"><b>Writes in the chat's tone</b><br><sub>Same language, same register; add a note like "say I'll be late".</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top"><b>Answers the right message</b><br><sub>In announcement threads full of "noted", it replies to the announcement itself.</sub></td>
    <td align="center" valign="top"><b>Insert or copy</b><br><sub>Insert types the reply into the compose box; generate more when none fit.</sub></td>
    <td align="center" valign="top"><b>Nine chat apps</b><br><sub>WhatsApp, Messenger, Instagram, Telegram, Discord, Slack, X, LinkedIn, Google Chat.</sub></td>
  </tr>
</table>

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Screenshots</h3>
<p align="center">The panel takes the chat app's colours, light or dark.</p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/panel-replies.png" alt="Three suggested replies beside a chat"></td>
    <td width="50%"><img src="docs/screenshots/panel-model-light.png" alt="The model picker on a light chat theme"></td>
  </tr>
  <tr>
    <td align="center"><b>Replies</b><br><sub>Three suggestions beside the conversation, ready to insert.</sub></td>
    <td align="center"><b>On a light theme</b><br><sub>The same panel in the site's own colours, with the model picker open.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/panel-config.png" alt="The launch screen"></td>
    <td><img src="docs/screenshots/popup-models.png" alt="Searching the model list for free models"></td>
  </tr>
  <tr>
    <td align="center"><b>Launch screen</b><br><sub>How much to read, how many replies, which model, a note.</sub></td>
    <td align="center"><b>Any model</b><br><sub>Every OpenRouter text model, searchable, with its price per million tokens.</sub></td>
  </tr>
</table>

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Getting started</h3>
<p align="center">Chrome 138+ on desktop, and a key from <a href="https://openrouter.ai/keys">openrouter.ai/keys</a>.</p>

```sh
git clone https://github.com/sami999khan999/reply-pilot.git
# chrome://extensions → Developer mode → Load unpacked → pick release/
# then click the toolbar icon, paste your key and pick a model
```

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">How it works</h3>
<p align="center">Nothing leaves the browser until you press Generate, and then only to OpenRouter.</p>

<table>
  <tr>
    <td width="33%" align="center" valign="top"><b>Encrypted at rest</b><br><sub>AES-GCM, under a browser key that can't be exported; never plain text on disk.</sub></td>
    <td width="33%" align="center" valign="top"><b>Out of the page's reach</b><br><sub>Kept in the extension's own storage: chat sites and their scripts can't read it.</sub></td>
    <td width="33%" align="center" valign="top"><b>Never shown again</b><br><sub>Checked with OpenRouter before saving; after that, only its last four characters.</sub></td>
  </tr>
</table>

> [!NOTE]
> WhatsApp and Messenger are the most tested. Elsewhere a site redesign can stop it reading messages, and the panel then says so. The details are in <a href="MANUAL.md">MANUAL.md</a>.

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Development</h3>
<p align="center">No dependencies: build into <code>release/</code> and commit it.</p>

```sh
npm run build      # node build.js → release/
npm test           # node --test
```

```
src/content/       the panel, the chat adapters, reading and inserting
src/worker/        the service worker: OpenRouter calls and the key
src/popup/         the toolbar popup
src/shared/        models, colours, scrolling
release/           the built extension (committed)
```

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Reply Pilot</h3>
<p align="center"><a href="#reply-pilot">Back to top</a> &nbsp;·&nbsp; <a href="MANUAL.md">The manual</a> &nbsp;·&nbsp; <a href="https://github.com/sami999khan999/reply-pilot/issues">Report an issue</a></p>
<p align="center"><sub>Made by <a href="https://github.com/sami999khan999">sami999khan999</a></sub></p>
