<div align="center">

<img src="icons/icon.svg" alt="" width="96">

# Reply Pilot

**Reply suggestions inside your chat apps, written by the AI model you pick.**

A Chrome extension that reads the open conversation, tells you whether it needs an answer, and drafts replies in the chat's own tone. One click puts a reply in the compose box. Runs on any model on OpenRouter, with your own key.

[![Chrome](https://img.shields.io/badge/Chrome_MV3-0c111d?style=for-the-badge&logo=googlechrome&logoColor=ffb454)](https://developer.chrome.com/docs/extensions) [![OpenRouter](https://img.shields.io/badge/OpenRouter-0c111d?style=for-the-badge&logo=openrouter&logoColor=ffb454)](https://openrouter.ai) [![JavaScript](https://img.shields.io/badge/JavaScript-0c111d?style=for-the-badge&logo=javascript&logoColor=ffb454)](https://developer.mozilla.org/docs/Web/JavaScript) [![No dependencies](https://img.shields.io/badge/dependencies-none-ffb454?style=for-the-badge&labelColor=0c111d)](package.json) [![Chat apps](https://img.shields.io/badge/chat_apps-9-ffb454?style=for-the-badge&labelColor=0c111d)](#works-on)

[**What it does**](#what-it-does) &nbsp;·&nbsp; [**Models**](#any-model-on-openrouter) &nbsp;·&nbsp; [**Works on**](#works-on) &nbsp;·&nbsp; [**Your key**](#your-key-stays-yours) &nbsp;·&nbsp; [**Install**](#install) &nbsp;·&nbsp; [**Manual**](MANUAL.md)

<br>

<img src="docs/screenshots/panel-replies.png" alt="The Reply Pilot panel beside a chat, with three suggested replies" width="100%">

</div>

<br>

<h2 align="center">What it does</h2>

<p align="center">Click the floating button in any supported chat, press <b>Generate replies</b>, pick one.</p>

<table>
  <tr>
    <td width="33%" align="center" valign="top"><b>Reads the chat</b><br><sub>Your messages and theirs, up to the number you set, loading older ones when it has to.</sub></td>
    <td width="33%" align="center" valign="top"><b>Says if you need to reply</b><br><sub>With a reason, so a thread that ended on “ok 👍” doesn't get a reply it doesn't need.</sub></td>
    <td width="33%" align="center" valign="top"><b>Writes in the chat's tone</b><br><sub>Same language, same register, formal to casual. Add a note like “say I'll be late”.</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top"><b>Answers the right message</b><br><sub>In announcement threads full of “noted”, it replies to the announcement itself.</sub></td>
    <td align="center" valign="top"><b>Insert or copy</b><br><sub>Insert types the reply into the compose box. Generate more when none fit.</sub></td>
    <td align="center" valign="top"><b>Looks like the site</b><br><sub>The panel takes the chat app's colours, light or dark, and follows when you switch.</sub></td>
  </tr>
</table>

<br>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/panel-config.png" alt="The launch screen"></td>
    <td width="50%"><img src="docs/screenshots/panel-model-light.png" alt="The model picker on a light chat theme"></td>
  </tr>
  <tr>
    <td align="center"><b>Launch screen</b><br><sub>How much to read, how many replies, which model, and a note for the replies.</sub></td>
    <td align="center"><b>On a light theme</b><br><sub>The same panel in the site's own colours, with the model picker open.</sub></td>
  </tr>
</table>

<br>

<h2 align="center">Any model on OpenRouter</h2>

<p align="center">A short list of good picks first, then every text model OpenRouter has, searchable.</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/popup.png" alt="The toolbar popup" width="340"></td>
    <td width="50%" align="center" valign="top"><img src="docs/screenshots/popup-models.png" alt="Searching the model list for free models" width="340"></td>
  </tr>
  <tr>
    <td align="center"><b>Toolbar popup</b><br><sub>Your key, the default model and how many messages to read.</sub></td>
    <td align="center"><b>Prices up front</b><br><sub>Each model shows its cost per million tokens, input / output. Free ones say <b>Free</b>.</sub></td>
  </tr>
</table>

<p align="center"><a href="MANUAL.md#setup">Setting up a key and a model →</a></p>

<br>

<h2 align="center">Works on</h2>

<p align="center">Nine chat apps on the web, each one a single config entry.</p>

<table align="center">
  <tr>
    <td align="center" width="140"><b>WhatsApp</b></td>
    <td align="center" width="140"><b>Messenger</b></td>
    <td align="center" width="140"><b>Instagram</b></td>
  </tr>
  <tr>
    <td align="center"><b>Telegram</b></td>
    <td align="center"><b>Discord</b></td>
    <td align="center"><b>Slack</b></td>
  </tr>
  <tr>
    <td align="center"><b>X</b></td>
    <td align="center"><b>LinkedIn</b></td>
    <td align="center"><b>Google Chat</b></td>
  </tr>
</table>

<p align="center"><sub>WhatsApp and Messenger are the most tested. On the others, a site redesign can stop it reading messages; the panel then says so instead of failing silently.</sub></p>

<p align="center"><a href="MANUAL.md#supported-platforms">Platforms in detail, and adding one →</a></p>

<br>

<h2 align="center">Your key stays yours</h2>

<p align="center">Nothing leaves the browser until you press Generate, and then only to OpenRouter.</p>

<table>
  <tr>
    <td width="33%" align="center" valign="top"><b>Encrypted at rest</b><br><sub>AES-GCM, under a browser key that can't be exported. Never in plain text on disk.</sub></td>
    <td width="33%" align="center" valign="top"><b>Out of the page's reach</b><br><sub>Kept in the extension's own storage. Chat sites, and the scripts running on them, can't read it.</sub></td>
    <td width="33%" align="center" valign="top"><b>Never shown again</b><br><sub>Checked with OpenRouter before saving. After that, only its last four characters.</sub></td>
  </tr>
</table>

<p align="center"><a href="MANUAL.md#privacy--key-security">What is sent, and how the key is kept →</a></p>

<br>

<h2 align="center">Install</h2>

<p align="center">Chrome 138+ on desktop, and a key from <a href="https://openrouter.ai/keys">openrouter.ai/keys</a>.</p>

```bash
git clone https://github.com/sami999khan999/reply_pilot.git
```

<p align="center">Open <code>chrome://extensions</code>, turn on <b>Developer mode</b>, click <b>Load unpacked</b> and choose the <code>release/</code> folder.<br>Then click the toolbar icon, paste your key and pick a model.</p>

<br>

<div align="center">
<sub>No server · no dependencies · bring your own key &nbsp;|&nbsp; <a href="MANUAL.md">Read the full manual</a></sub>
</div>
