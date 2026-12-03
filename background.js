// Background script: holds the API key and is the only place that talks to the Claude API.
// Content scripts send { type: "breakdown", text } and get back { ok, data } or { ok: false, error }.

const API_URL = "https://api.anthropic.com/v1/messages";
const DEFAULT_MODEL = "claude-opus-5-5";
// Models that accept the server-side refusal fallback ("default" form).
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);
const MAX_CHARS = 300;
const CACHE_LIMIT = 100;

const cache = new Map(); // key: model + "\n" + text -> breakdown object

const SYSTEM_PROMPT = `You are a Japanese language tutor. The user selected a Japanese word or phrase on a web page and wants it broken down for a learner whose first language is English.

Return JSON that matches the provided schema:
- phrase: the text exactly as given.
- reading: the whole phrase in hiragana (katakana words may stay in katakana).
- romaji: Hepburn romanization with macrons for long vowels (e.g. benkyō).
- translation: a natural English translation, short.
- words: split the phrase into words in order, covering all of it, including particles and auxiliaries (skip punctuation). For each: surface form as it appears, its dictionary_form, reading in hiragana, romaji, a concise English meaning (for particles and conjugations, explain the function, e.g. "topic marker", "polite past"), part_of_speech (e.g. "Noun · Suru verb", "Particle", "Ichidan verb, polite past"), and jlpt level ("N5".."N1", or "" if unknown or not applicable).
- kanji: every distinct kanji character in the phrase, in order of first appearance (no kana, no duplicates). For each: character, meaning (2-4 short English keywords, comma separated), on_readings in katakana, kun_readings in hiragana with okurigana after a dot (e.g. "つよ.い"), stroke_count, jlpt ("N5".."N1" or ""), and components: the 1-4 main visual parts/radicals that make up the character, each with its character and a one-word English meaning. Use [] for components only if the kanji is itself a basic radical.
- notes: one or two short sentences on grammar, nuance or usage that a learner would find helpful, or "" if there is nothing worth adding.

Be accurate. If the text contains no Japanese, still fill the fields as best you can and use empty arrays.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["phrase", "reading", "romaji", "translation", "words", "kanji", "notes"],
  properties: {
    phrase: { type: "string" },
    reading: { type: "string" },
    romaji: { type: "string" },
    translation: { type: "string" },
    words: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["surface", "dictionary_form", "reading", "romaji", "meaning", "part_of_speech", "jlpt"],
        properties: {
          surface: { type: "string" },
          dictionary_form: { type: "string" },
          reading: { type: "string" },
          romaji: { type: "string" },
          meaning: { type: "string" },
          part_of_speech: { type: "string" },
          jlpt: { type: "string", enum: ["N5", "N4", "N3", "N2", "N1", ""] }
        }
      }
    },
    kanji: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["character", "meaning", "on_readings", "kun_readings", "stroke_count", "jlpt", "components"],
        properties: {
          character: { type: "string" },
          meaning: { type: "string" },
          on_readings: { type: "array", items: { type: "string" } },
          kun_readings: { type: "array", items: { type: "string" } },
          stroke_count: { type: "integer" },
          jlpt: { type: "string", enum: ["N5", "N4", "N3", "N2", "N1", ""] },
          components: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["character", "meaning"],
              properties: {
                character: { type: "string" },
                meaning: { type: "string" }
              }
            }
          }
        }
      }
    },
    notes: { type: "string" }
  }
};

async function getSettings() {
  const { apiKey = "", model = DEFAULT_MODEL } = await browser.storage.local.get(["apiKey", "model"]);
  return { apiKey: apiKey.trim(), model: model || DEFAULT_MODEL };
}

class UserError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

async function callClaude(text, { apiKey, model }) {
  const headers = {
    "content-type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
    // Required for CORS when calling the API from a browser context.
    "anthropic-dangerous-direct-browser-access": "true"
  };
  const body = {
    model,
    max_tokens: 16000,
    system: SYSTEM_PROMPT,
    output_config: {
      effort: "low",
      format: { type: "json_schema", schema: SCHEMA }
    },
    messages: [{ role: "user", content: text }]
  };
  if (FALLBACK_MODELS.has(model)) {
    headers["anthropic-beta"] = "server-side-fallback-2026-07-01";
    body.fallbacks = "default";
  }

  let res;
  try {
    res = await fetch(API_URL, { method: "POST", headers, body: JSON.stringify(body) });
  } catch (e) {
    throw new UserError("Couldn't reach the Claude API. Check your connection.", "network");
  }

  if (!res.ok) {
    let detail = "";
    try {
      detail = (await res.json())?.error?.message || "";
    } catch (_) {}
    if (res.status === 401) throw new UserError("Your API key was rejected. Check it in the extension settings.", "auth");
    if (res.status === 403) throw new UserError("This API key doesn't have access to that model. " + detail, "auth");
    if (res.status === 429) throw new UserError("Rate limited by the Claude API. Try again in a moment.", "rate");
    if (res.status === 529 || res.status >= 500) throw new UserError("The Claude API is busy right now. Try again shortly.", "server");
    throw new UserError(`Claude API error (${res.status}). ${detail}`.trim(), "api");
  }

  const msg = await res.json();
  if (msg.stop_reason === "refusal") {
    throw new UserError("Claude declined to break down this text.", "refusal");
  }
  if (msg.stop_reason === "max_tokens") {
    throw new UserError("The breakdown was too long. Try selecting a shorter phrase.", "length");
  }
  const textBlock = (msg.content || []).find((b) => b.type === "text");
  if (!textBlock) throw new UserError("Claude returned an empty response.", "empty");
  try {
    return JSON.parse(textBlock.text);
  } catch (_) {
    throw new UserError("Claude returned a response that couldn't be read.", "parse");
  }
}

async function breakdown(text) {
  text = (text || "").trim();
  if (!text) throw new UserError("Nothing selected.", "empty");
  if (text.length > MAX_CHARS) {
    throw new UserError(`Selection is too long (${text.length} characters). Select ${MAX_CHARS} characters or fewer.`, "length");
  }
  const settings = await getSettings();
  if (!settings.apiKey) {
    throw new UserError("Add your Anthropic API key in the extension settings to start.", "no_key");
  }
  const key = settings.model + "\n" + text;
  if (cache.has(key)) return cache.get(key);

  const data = await callClaude(text, settings);
  cache.set(key, data);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  return data;
}

browser.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "breakdown") {
    return breakdown(msg.text).then(
      (data) => ({ ok: true, data }),
      (err) => ({ ok: false, error: err.message, code: err.code || "unknown" })
    );
  }
  if (msg?.type === "openOptions") {
    return browser.runtime.openOptionsPage();
  }
  return undefined;
});

browser.browserAction.onClicked.addListener(() => browser.runtime.openOptionsPage());

browser.storage.onChanged.addListener((changes) => {
  if (changes.model || changes.apiKey) cache.clear();
});
