# Joshu 助手 (Firefox extension)

Joshu (助手, "assistant") is a Japanese reading helper. Select Japanese text on any web page and a small 助手 icon appears next to it. Click the icon to open a popup that breaks the text down:

- reading in hiragana and romaji, plus an English translation
- each word: reading, meaning, part of speech, JLPT level, and dictionary form for conjugated words
- each kanji: meaning, on and kun readings, stroke count, JLPT level, and its component parts
- a short grammar or usage note
- a speaker button that reads the text aloud, and a link to Jisho

The breakdown comes from an AI model you choose (Claude, GPT, Gemini, DeepSeek or Muse), so it can contain mistakes.

## Install

1. Open `about:debugging#/runtime/this-firefox` in Firefox (version 140 or later).
2. Click **Load Temporary Add-on…** and choose `manifest.json` in this folder.
3. Click the 助手 toolbar button to open the settings. Pick a provider, paste that provider's API key, pick a model, and click **Test with 日本語**.

Firefox removes a temporary add-on when it restarts. To keep it installed, sign the extension as an unlisted add-on on addons.mozilla.org (`npx web-ext sign`), or use Firefox Developer Edition and set `xpinstall.signatures.required` to `false`.

## How it works

| File | Role |
|------|------|
| `content.js` | Watches for text selections that contain Japanese (300 characters at most), shows the icon, and renders the popup inside a closed shadow root so page CSS can't affect it. Model output is inserted with `textContent` only. |
| `styles.js` | Popup CSS. The colours, radii and layout come from the pen.dev design in `designs/popup.pen`. |
| `background.js` | Holds the API keys and calls the chosen provider with a JSON schema for the reply. It checks and cleans up the reply before showing it, and keeps the last 100 results in memory. |
| `options.html` / `options.js` | Settings page: provider, API key for each provider, and model. |

## Providers

| Provider | Default model | Endpoint | How the JSON reply is enforced |
|----------|---------------|----------|--------------------------------|
| Claude (Anthropic) | `claude-opus-5-5` | `api.anthropic.com/v1/messages` | Structured outputs (JSON schema), `effort: "low"`, server-side refusal fallback |
| GPT (OpenAI) | `gpt-6.2-astra` | `api.openai.com/v1/chat/completions` | `json_schema` with `strict: true` |
| Gemini (Google) | `gemini-4-argon` | `generativelanguage.googleapis.com/v1beta/…:generateContent` | `responseJsonSchema` |
| DeepSeek | `deepseek-v4-pro` | `api.deepseek.com/chat/completions` | JSON mode, with the schema in the prompt |
| Muse (Meta) | `muse-spark-1.3` | `api.meta.ai/v1/chat/completions` | JSON mode, with the schema in the prompt |

- **Model names:** the defaults were current in December 2026. **Load models** in settings lists the models your key can use, and the model field accepts any ID.
- **Fallback:** if a provider rejects the strict JSON option, the extension retries with a simpler JSON mode, then with the schema in the prompt only.
- **Privacy:** each key is stored in `browser.storage.local` and sent only to its own provider. Text you select goes to the chosen provider only when you click the icon.

## Design

`designs/popup.pen` and `designs/popup.png` are the pen.dev source and export for the popup. To revise the design:

```sh
pen --in designs/popup.pen --out designs/popup.pen --prompt "..." --export designs/popup.png --export-scale 2
```

## Publishing to AMO

The package leaves out docs and designs (see `web-ext-config.mjs`). `amo-metadata.json` holds the listing summary, category and license that AMO needs for the first listed version.

1. Create API credentials at <https://addons.mozilla.org/developers/addon/api/key/>.
2. Sign and submit:

   ```sh
   export WEB_EXT_API_KEY=...      # JWT issuer
   export WEB_EXT_API_SECRET=...   # JWT secret
   npx web-ext sign --channel=listed --amo-metadata=amo-metadata.json
   ```

3. In the AMO Developer Hub, open the add-on's **Edit Product Page** and paste `PRIVACY.md` as the privacy policy. AMO requires one because the add-on sends selected text to AI providers.

## License

MIT. See `LICENSE`.
