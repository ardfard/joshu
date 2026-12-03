const $ = (id) => document.getElementById(id);

const KEY_LINKS = {
  anthropic: { name: "Anthropic", url: "https://console.anthropic.com/settings/keys", placeholder: "sk-ant-..." },
  openai: { name: "OpenAI", url: "https://platform.openai.com/api-keys", placeholder: "sk-..." },
  gemini: { name: "Google AI Studio", url: "https://aistudio.google.com/apikey", placeholder: "AIza..." },
  deepseek: { name: "DeepSeek", url: "https://platform.deepseek.com/api_keys", placeholder: "sk-..." },
  meta: { name: "Meta", url: "https://dev.meta.ai/", placeholder: "Meta Model API key" }
};

let providers = {}; // from background: { id: { label, defaultModel } }
let keys = {};
let models = {};
let shown = null; // provider whose values are in the form

function setStatus(el, text, kind = "") {
  el.textContent = text;
  el.className = kind;
}

// Keep edits to the current provider before switching to another one.
function captureForm() {
  if (!shown) return;
  keys[shown] = $("apiKey").value.trim();
  models[shown] = $("model").value.trim();
}

function showProvider(p) {
  captureForm();
  shown = p;
  const info = KEY_LINKS[p];
  $("apiKeyLabel").textContent = `${providers[p].label} API key`;
  $("apiKey").placeholder = info.placeholder;
  $("apiKey").value = keys[p] || "";
  $("keyLink").textContent = `Get a ${info.name} key`;
  $("keyLink").href = info.url;
  $("model").value = models[p] || providers[p].defaultModel;
  $("model").placeholder = providers[p].defaultModel;
  $("modelList").replaceChildren();
  setStatus($("modelStatus"), "");
  setStatus($("status"), "");
}

async function load() {
  providers = await browser.runtime.sendMessage({ type: "getProviders" });
  const s = await browser.storage.local.get(["provider", "keys", "models", "apiKey", "model"]);
  keys = s.keys || {};
  models = s.models || {};
  if (s.apiKey && !keys.anthropic) keys.anthropic = s.apiKey; // settings from version 1.0
  if (s.model && !models.anthropic) models.anthropic = s.model;
  const p = providers[s.provider] ? s.provider : "anthropic";
  $("provider").value = p;
  showProvider(p);
}

async function save() {
  captureForm();
  await browser.storage.local.set({ provider: $("provider").value, keys, models });
  await browser.storage.local.remove(["apiKey", "model"]);
  setStatus($("status"), "Saved.", "ok");
}

$("provider").addEventListener("change", () => showProvider($("provider").value));
$("save").addEventListener("click", save);

$("loadModels").addEventListener("click", async () => {
  const btn = $("loadModels");
  btn.disabled = true;
  setStatus($("modelStatus"), "Loading…");
  const res = await browser.runtime.sendMessage({ type: "listModels", provider: shown, apiKey: $("apiKey").value });
  btn.disabled = false;
  if (!res?.ok) return setStatus($("modelStatus"), res?.error || "Couldn't load models.", "err");
  $("modelList").replaceChildren(...res.models.map((id) => Object.assign(document.createElement("option"), { value: id })));
  setStatus($("modelStatus"), `${res.models.length} models found. Click the model field to pick one.`, "ok");
});

$("test").addEventListener("click", async () => {
  await save();
  setStatus($("status"), "Testing…");
  $("test").disabled = true;
  const res = await browser.runtime.sendMessage({ type: "breakdown", text: "日本語" });
  $("test").disabled = false;
  if (res?.ok) setStatus($("status"), `Works (${res.provider}): 日本語 = “${res.data.translation}”`, "ok");
  else setStatus($("status"), res?.error || "Test failed.", "err");
});

load();
