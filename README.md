# Jyosyu 助手 (Firefox extension)

Jyosyu (助手, "assistant") is a Japanese reading helper. Select Japanese text on any web page and a small 字 icon appears next to it. Click the icon to open a popup that breaks the text down:

- reading in hiragana and romaji, plus an English translation
- each word: reading, meaning, part of speech, JLPT level, and dictionary form for conjugated words
- each kanji: meaning, on and kun readings, stroke count, JLPT level, and its component parts
- a short grammar or usage note
- a speaker button that reads the text aloud, and a link to Jisho

Claude writes the breakdown, so it can contain mistakes.

## Install

1. Open `about:debugging#/runtime/this-firefox` in Firefox (version 140 or later).
2. Click **Load Temporary Add-on…** and choose `manifest.json` in this folder.
3. Click the 字 toolbar button to open the settings. Paste your Anthropic API key (from <https://console.anthropic.com/settings/keys>), pick a model, and click **Test with 日本語**.

Firefox removes a temporary add-on when it restarts. To keep it installed, sign the extension as an unlisted add-on on addons.mozilla.org (`npx web-ext sign`), or use Firefox Developer Edition and set `xpinstall.signatures.required` to `false`.

## How it works

| File | Role |
|------|------|
| `content.js` | Watches for text selections that contain Japanese (300 characters at most), shows the icon, and renders the popup inside a closed shadow root so page CSS can't affect it. Model output is inserted with `textContent` only. |
| `styles.js` | Popup CSS. The colours, radii and layout come from the pen.dev design in `designs/popup.pen`. |
| `background.js` | Holds the API key and calls the Claude Messages API with a JSON schema (structured outputs), so the reply always has the same shape. It keeps the last 100 results in memory. |
| `options.html` / `options.js` | Settings page for the API key and the model. |

- **Default model:** Claude Opus 5.5 at `effort: "low"`. In settings you can switch to Sonnet 5.5 or Haiku 5.5, which are faster and cheaper.
- **Refusals:** Opus and Sonnet requests turn on Anthropic's server-side refusal fallback.
- **Privacy:** Your API key is stored in `browser.storage.local` and sent only to `api.anthropic.com`. Text you select goes to Anthropic only when you click the icon.

## Design

`designs/popup.pen` and `designs/popup.png` are the pen.dev source and export for the popup. To revise the design:

```sh
pen --in designs/popup.pen --out designs/popup.pen --prompt "..." --export designs/popup.png --export-scale 2
```
