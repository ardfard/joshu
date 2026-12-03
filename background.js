// Background script: holds the API keys and is the only place that talks to model providers.
// Content scripts send { type: "breakdown", text } and get back { ok, data, provider } or { ok: false, error, code }.
// The options page sends { type: "listModels", provider, apiKey } to fetch the models a key can use.

const MAX_CHARS = 300;
const CACHE_LIMIT = 100;
const MAX_OUTPUT_TOKENS = 16000;

// Defaults are suggestions only: the settings page can load the live model list or take any model ID.
const PROVIDERS = {
  anthropic: { label: "Claude", defaultModel: "claude-opus-5-5" },
  openai: { label: "GPT", defaultModel: "gpt-6.2-astra" },
  gemini: { label: "Gemini", defaultModel: "gemini-4-argon" },
  deepseek: { label: "DeepSeek", defaultModel: "deepseek-v4-pro" },
  meta: { label: "Muse", defaultModel: "muse-spark-1.3" }
};

// Claude models that accept the server-side refusal fallback ("default" form).
const ANTHROPIC_FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

const cache = new Map(); // key: provider + model + text -> breakdown object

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

const JLPT = { type: "string", enum: ["N5", "N4", "N3", "N2", "N1", ""] };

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
          jlpt: JLPT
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
          jlpt: JLPT,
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

// For providers without schema enforcement, the schema goes into the prompt as well.
const JSON_PROMPT = `${SYSTEM_PROMPT}

Respond with only one JSON object, no markdown fences and no other text. It must match this JSON Schema:
${JSON.stringify(SCHEMA)}`;

class UserError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

// ---------- Settings ----------

async function getSettings() {
  const s = await browser.storage.local.get(["provider", "keys", "models", "apiKey", "model"]);
  const keys = s.keys || {};
  const models = s.models || {};
  // Migrate settings saved by version 1.0 (Claude only).
  if (s.apiKey && !keys.anthropic) keys.anthropic = s.apiKey;
  if (s.model && !models.anthropic) models.anthropic = s.model;
  const provider = PROVIDERS[s.provider] ? s.provider : "anthropic";
  return {
    provider,
    apiKey: (keys[provider] || "").trim(),
    model: (models[provider] || "").trim() || PROVIDERS[provider].defaultModel
  };
}

// ---------- HTTP helpers ----------

async function post(url, headers, body) {
  let res;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  } catch (_) {
    throw new UserError("Couldn't reach the model provider. Check your connection.", "network");
  }
  let json = null;
  try {
    json = await res.json();
  } catch (_) {}
  return { status: res.status, ok: res.ok, json };
}

function errorDetail(json) {
  const e = json?.error;
  if (!e) return "";
  if (typeof e === "string") return e;
  return e.message || "";
}

function throwHttpError(status, json, label) {
  const detail = errorDetail(json);
  if (status === 401) throw new UserError(`Your ${label} API key was rejected. Check it in the extension settings.`, "auth");
  if (status === 402) throw new UserError(`Your ${label} account is out of credit. ${detail}`.trim(), "auth");
  if (status === 403) throw new UserError(`This ${label} API key isn't allowed to use that model. ${detail}`.trim(), "auth");
  if (status === 404) throw new UserError(`${label} doesn't recognise that model. Pick another in the settings. ${detail}`.trim(), "model");
  if (status === 429) throw new UserError(`Rate limited by ${label}. Try again in a moment.`, "rate");
  if (status === 529 || status >= 500) throw new UserError(`${label} is busy right now. Try again shortly.`, "server");
  throw new UserError(`${label} API error (${status}). ${detail}`.trim(), "api");
}

// Accepts plain JSON or JSON wrapped in ```json fences or surrounding text.
function parseJsonText(text) {
  if (!text) throw new UserError("The model returned an empty response.", "empty");
  const attempts = [text.trim()];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) attempts.push(fenced[1].trim());
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first !== -1 && last > first) attempts.push(text.slice(first, last + 1));
  for (const a of attempts) {
    try {
      return JSON.parse(a);
    } catch (_) {}
  }
  throw new UserError("The model returned a response that couldn't be read.", "parse");
}

// ---------- Providers ----------

async function callAnthropic(text, { apiKey, model }) {
  const headers = {
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
    // Required for CORS when calling the API from a browser context.
    "anthropic-dangerous-direct-browser-access": "true"
  };
  const body = {
    model,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: SYSTEM_PROMPT,
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content: text }]
  };
  if (ANTHROPIC_FALLBACK_MODELS.has(model)) {
    headers["anthropic-beta"] = "server-side-fallback-2026-07-01";
    body.fallbacks = "default";
  }
  const res = await post("https://api.anthropic.com/v1/messages", headers, body);
  if (!res.ok) throwHttpError(res.status, res.json, "Claude");
  const msg = res.json;
  if (msg.stop_reason === "refusal") throw new UserError("Claude declined to break down this text.", "refusal");
  if (msg.stop_reason === "max_tokens") throw new UserError("The breakdown was too long. Try selecting a shorter phrase.", "length");
  const block = (msg.content || []).find((b) => b.type === "text");
  return parseJsonText(block?.text);
}

// OpenAI, DeepSeek and Meta (Muse) share the Chat Completions format.
const CHAT_ENDPOINTS = {
  openai: "https://api.openai.com/v1/chat/completions",
  deepseek: "https://api.deepseek.com/chat/completions",
  meta: "https://api.meta.ai/v1/chat/completions"
};

async function callChatCompletions(provider, text, { apiKey, model }) {
  const label = PROVIDERS[provider].label;
  const url = CHAT_ENDPOINTS[provider];
  const headers = { authorization: `Bearer ${apiKey}` };
  const messages = [
    { role: "system", content: JSON_PROMPT },
    { role: "user", content: text }
  ];

  // Try the strictest output mode the provider is known to support, then fall back
  // to plain JSON mode, then to prompt-only, if the provider rejects the parameter.
  const formats =
    provider === "openai"
      ? [{ type: "json_schema", json_schema: { name: "breakdown", strict: true, schema: SCHEMA } }, { type: "json_object" }, null]
      : [{ type: "json_object" }, null];

  let res;
  for (const format of formats) {
    const body = { model, messages };
    if (provider === "openai") body.max_completion_tokens = MAX_OUTPUT_TOKENS;
    else body.max_tokens = 8192;
    if (format) body.response_format = format;
    res = await post(url, headers, body);
    if (res.ok || res.status !== 400 || !format) break;
    // Only retry when the error is about the output format, not e.g. a bad model.
    if (!/response_format|json_schema|json_object|structured/i.test(errorDetail(res.json))) break;
  }
  if (!res.ok) throwHttpError(res.status, res.json, label);

  const choice = res.json?.choices?.[0];
  if (!choice) throw new UserError(`${label} returned an empty response.`, "empty");
  if (choice.message?.refusal) throw new UserError(`${label} declined to break down this text.`, "refusal");
  if (choice.finish_reason === "length") throw new UserError("The breakdown was too long. Try selecting a shorter phrase.", "length");
  if (choice.finish_reason === "content_filter") throw new UserError(`${label} declined to break down this text.`, "refusal");
  return parseJsonText(choice.message?.content);
}

async function callGemini(text, { apiKey, model }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const headers = { "x-goog-api-key": apiKey };
  const base = {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [{ role: "user", parts: [{ text }] }]
  };
  let res = await post(url, headers, {
    ...base,
    generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS, responseMimeType: "application/json", responseJsonSchema: SCHEMA }
  });
  if (res.status === 400 && /schema|responseJsonSchema|mime/i.test(errorDetail(res.json))) {
    res = await post(url, headers, {
      systemInstruction: { parts: [{ text: JSON_PROMPT }] },
      contents: base.contents,
      generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS, responseMimeType: "application/json" }
    });
  }
  if (!res.ok) throwHttpError(res.status, res.json, "Gemini");

  const data = res.json;
  if (data?.promptFeedback?.blockReason) throw new UserError("Gemini declined to break down this text.", "refusal");
  const cand = data?.candidates?.[0];
  if (!cand) throw new UserError("Gemini returned an empty response.", "empty");
  if (cand.finishReason === "MAX_TOKENS") throw new UserError("The breakdown was too long. Try selecting a shorter phrase.", "length");
  if (["SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"].includes(cand.finishReason)) {
    throw new UserError("Gemini declined to break down this text.", "refusal");
  }
  const out = (cand.content?.parts || [])
    .filter((p) => typeof p.text === "string" && !p.thought)
    .map((p) => p.text)
    .join("");
  return parseJsonText(out);
}

// ---------- Output validation ----------

const str = (v) => (typeof v === "string" ? v : v == null ? "" : String(v));
const strList = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const jlpt = (v) => (/^N[1-5]$/.test(str(v).toUpperCase()) ? str(v).toUpperCase() : "");

// Models without schema enforcement can drift from the schema; coerce to the shape the popup expects.
function normalize(d, text) {
  if (!d || typeof d !== "object") throw new UserError("The model returned a response that couldn't be read.", "parse");
  return {
    phrase: str(d.phrase) || text,
    reading: str(d.reading),
    romaji: str(d.romaji),
    translation: str(d.translation),
    notes: str(d.notes),
    words: (Array.isArray(d.words) ? d.words : [])
      .filter((w) => w && typeof w === "object" && str(w.surface))
      .map((w) => ({
        surface: str(w.surface),
        dictionary_form: str(w.dictionary_form),
        reading: str(w.reading),
        romaji: str(w.romaji),
        meaning: str(w.meaning),
        part_of_speech: str(w.part_of_speech),
        jlpt: jlpt(w.jlpt)
      })),
    kanji: (Array.isArray(d.kanji) ? d.kanji : [])
      .filter((k) => k && typeof k === "object" && str(k.character))
      .map((k) => ({
        character: str(k.character),
        meaning: str(k.meaning),
        on_readings: strList(k.on_readings),
        kun_readings: strList(k.kun_readings),
        stroke_count: Number.isInteger(Number(k.stroke_count)) ? Number(k.stroke_count) : 0,
        jlpt: jlpt(k.jlpt),
        components: (Array.isArray(k.components) ? k.components : [])
          .filter((c) => c && typeof c === "object" && str(c.character))
          .map((c) => ({ character: str(c.character), meaning: str(c.meaning) }))
      }))
  };
}

// ---------- Breakdown ----------

async function breakdown(text) {
  text = (text || "").trim();
  if (!text) throw new UserError("Nothing selected.", "empty");
  if (text.length > MAX_CHARS) {
    throw new UserError(`Selection is too long (${text.length} characters). Select ${MAX_CHARS} characters or fewer.`, "length");
  }
  const settings = await getSettings();
  const label = PROVIDERS[settings.provider].label;
  if (!settings.apiKey) {
    throw new UserError(`Add your ${label} API key in the extension settings to start.`, "no_key");
  }
  const key = `${settings.provider}\n${settings.model}\n${text}`;
  if (cache.has(key)) return { data: cache.get(key), label };

  let raw;
  if (settings.provider === "anthropic") raw = await callAnthropic(text, settings);
  else if (settings.provider === "gemini") raw = await callGemini(text, settings);
  else raw = await callChatCompletions(settings.provider, text, settings);

  const data = normalize(raw, text);
  cache.set(key, data);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  return { data, label };
}

// ---------- Model listing (for the settings page) ----------

async function get(url, headers) {
  let res;
  try {
    res = await fetch(url, { headers });
  } catch (_) {
    throw new UserError("Couldn't reach the model provider. Check your connection.", "network");
  }
  let json = null;
  try {
    json = await res.json();
  } catch (_) {}
  return { status: res.status, ok: res.ok, json };
}

async function listModels(provider, apiKey) {
  if (!PROVIDERS[provider]) throw new UserError("Unknown provider.", "api");
  apiKey = (apiKey || "").trim();
  const label = PROVIDERS[provider].label;
  if (!apiKey) throw new UserError(`Enter your ${label} API key first.`, "no_key");

  let res;
  let ids = [];
  if (provider === "anthropic") {
    res = await get("https://api.anthropic.com/v1/models?limit=1000", {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true"
    });
    if (res.ok) ids = (res.json?.data || []).map((m) => m.id);
  } else if (provider === "gemini") {
    res = await get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", { "x-goog-api-key": apiKey });
    if (res.ok) {
      ids = (res.json?.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
        .map((m) => str(m.name).replace(/^models\//, ""));
    }
  } else {
    const url = CHAT_ENDPOINTS[provider].replace(/chat\/completions$/, "models");
    res = await get(url, { authorization: `Bearer ${apiKey}` });
    if (res.ok) ids = (res.json?.data || []).map((m) => m.id);
    // OpenAI lists embedding, audio and image models too; keep the chat ones.
    if (provider === "openai") ids = ids.filter((id) => /^(gpt|o\d|chatgpt)/i.test(id) && !/audio|realtime|image|tts|transcribe|search/i.test(id));
  }
  if (!res.ok) throwHttpError(res.status, res.json, label);
  return [...new Set(ids.filter(Boolean))].sort();
}

// ---------- Messaging ----------

browser.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "breakdown") {
    return breakdown(msg.text).then(
      ({ data, label }) => ({ ok: true, data, provider: label }),
      (err) => ({ ok: false, error: err.message, code: err.code || "unknown" })
    );
  }
  if (msg?.type === "listModels") {
    return listModels(msg.provider, msg.apiKey).then(
      (models) => ({ ok: true, models }),
      (err) => ({ ok: false, error: err.message, code: err.code || "unknown" })
    );
  }
  if (msg?.type === "getProviders") {
    return Promise.resolve(PROVIDERS);
  }
  if (msg?.type === "openOptions") {
    return browser.runtime.openOptionsPage();
  }
  return undefined;
});

browser.browserAction.onClicked.addListener(() => browser.runtime.openOptionsPage());

browser.storage.onChanged.addListener(() => cache.clear());
