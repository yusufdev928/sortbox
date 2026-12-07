# Sortbox

A Chrome and Firefox extension for quick notes. Paste text or a screenshot, and Sortbox files it into the right notebook ("database") by keyword. Everything stays in your browser.

![Sortbox icon](icons/icon128.png)

[![Download for Chrome](https://img.shields.io/badge/Download-Chrome-153448?style=for-the-badge&logo=googlechrome&logoColor=white)](../../releases/latest/download/sortbox-chrome.zip)
[![Download for Firefox](https://img.shields.io/badge/Download-Firefox-153448?style=for-the-badge&logo=firefoxbrowser&logoColor=white)](../../releases/latest/download/sortbox-firefox.zip)

Or pick your browser on the download page: **https://yusufdev928.github.io/sortbox/**

## Features

- Paste text or screenshots into the popup (Ctrl+V), drop an image, or capture the current tab.
- Automatic sorting by keyword into databases you define (starts with Work, School, Ideas, Random).
- Highlight text on any page, right-click, and choose **Send to Sortbox**.
- Library page with search, editing, moving notes between databases, and Markdown export.
- Backup and restore to a JSON file.
- Optional **Sort with Claude**: uses your own Anthropic API key to pick the database, write a title, summary and tags, and read text out of screenshots.

## Install

Sortbox isn't on the Chrome Web Store or Firefox Add-ons. Download the version for your browser with the buttons above, then:

### Chrome (also Edge, Brave, Arc)

1. Unzip `sortbox-chrome.zip` somewhere permanent (Chrome loads the extension from that folder, so don't delete it).
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the unzipped folder (the one that contains `manifest.json`).
4. Pin Sortbox from the puzzle-piece menu. Shortcut: **Ctrl+Shift+Y** (Cmd+Shift+Y on Mac).

To update, unzip the new download into the same folder and click the reload icon on the Sortbox card in `chrome://extensions`. Your notes are kept.

### Firefox (128 or newer)

- **Signed `.xpi`** (when the release has one): open `sortbox-firefox.xpi` in Firefox and click **Add**.
- **Unsigned zip**: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and pick `sortbox-firefox.zip`. Firefox removes temporary add-ons when it restarts.

## Use

- Click the toolbar icon or press Ctrl+Shift+Y. Paste, check the suggested database (click a chip to override), and press **Ctrl+Enter** to save.
- **Library** opens all your notes. **Settings** is where you rename databases, edit keywords, add or delete databases, and choose where unmatched notes go.
- Keyword sorting uses whole-word matches; multi-word phrases count double. The database with the most hits wins.

## Sort with Claude (optional)

In Settings, turn on Sort with Claude and paste an Anthropic API key (get one at console.anthropic.com). The default model is `claude-haiku-5-5`; you can change it. Each sort is one API call billed to your key.

## Privacy

- Notes and screenshots are stored locally in your browser profile (IndexedDB). Nothing is synced or uploaded.
- The only network request Sortbox makes is to `api.anthropic.com`, and only when you click Sort with Claude. That request includes the note text and any screenshots.
- Your API key is stored in `chrome.storage.local` in your profile and is left out of backup files.
- Uninstalling the extension deletes your notes. Download a backup first.

## Files

| File | What it does |
| --- | --- |
| `manifest.json` | Extension config (Manifest V3) |
| `popup.html`, `popup.js` | The capture popup |
| `notes.html`, `notes.js` | Library and settings page |
| `classify.js` | Keyword sorting and the optional Claude call |
| `store.js` | Storage (IndexedDB for notes, chrome.storage for settings) |
| `background.js` | Right-click menu |
| `styles.css` | Shared styles, light and dark |
| `scripts/build.mjs` | Builds the Chrome and Firefox packages into `dist/` |
| `docs/` | The GitHub Pages download page |

No dependencies. The repo folder loads directly in Chrome as-is; `node scripts/build.mjs` makes `dist/chrome` and `dist/firefox` (Firefox needs a slightly different manifest).

## Releasing

1. Bump `version` in `manifest.json` and push.
2. On GitHub, go to **Actions > Release > Run workflow**. It builds both versions and publishes them as a GitHub Release. The download buttons always point at the latest release.
3. Optional, for a Firefox build that installs permanently: add repo secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` ([get API keys](https://addons.mozilla.org/developers/addon/api/key/)). The workflow then also attaches a Mozilla-signed `sortbox-firefox.xpi`.

The download page is published by the **Pages** workflow (one-time setup: **Settings > Pages > Source: GitHub Actions**).

## License

MIT. See [LICENSE](LICENSE).
