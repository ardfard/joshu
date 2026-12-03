const $ = (id) => document.getElementById(id);

function setStatus(text, kind = "") {
  $("status").textContent = text;
  $("status").className = kind;
}

async function load() {
  const { apiKey = "", model = "claude-opus-5-5" } = await browser.storage.local.get(["apiKey", "model"]);
  $("apiKey").value = apiKey;
  $("model").value = model;
}

async function save() {
  await browser.storage.local.set({ apiKey: $("apiKey").value.trim(), model: $("model").value });
  setStatus("Saved.", "ok");
}

$("save").addEventListener("click", save);

$("test").addEventListener("click", async () => {
  await save();
  setStatus("Testing…");
  const res = await browser.runtime.sendMessage({ type: "breakdown", text: "日本語" });
  if (res?.ok) setStatus(`Works: 日本語 = “${res.data.translation}”`, "ok");
  else setStatus(res?.error || "Test failed.", "err");
});

load();
