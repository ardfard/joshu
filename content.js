// Content script: shows a 字 icon next to selected Japanese text and, on click,
// a popup with the breakdown returned by the background script.
// All model output is rendered with textContent, never as HTML.

(() => {
  if (window.__kbLoaded) return;
  window.__kbLoaded = true;

  const JP_RE = /[぀-ヿ㐀-䶿一-鿿豈-﫿ｦ-ﾟ]/;
  const MAX_CHARS = 300;

  let host = null; // shadow host element
  let root = null; // shadow root
  let wrap = null; // .kb container inside shadow
  let trigger = null;
  let popup = null;
  let current = null; // { text, rect } for the active selection
  let requestId = 0;

  // ---------- DOM helpers ----------
  function h(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v);
      }
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  function svgIcon(paths) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    for (const d of paths) {
      const p = document.createElementNS(ns, "path");
      p.setAttribute("d", d);
      svg.append(p);
    }
    return svg;
  }
  const ICON_SPEAKER = ["M11 5 6 9H3v6h3l5 4V5z", "M15.5 8.5a5 5 0 0 1 0 7", "M18.5 5.5a9 9 0 0 1 0 13"];
  const ICON_CLOSE = ["M18 6 6 18", "M6 6l12 12"];
  const ICON_ARROW = ["M7 17 17 7", "M8 7h9v9"];

  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement("jyosyu-root");
    host.style.cssText = "position:absolute;top:0;left:0;width:0;height:0;z-index:2147483647;";
    root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = window.__KB_STYLES__ || "";
    wrap = h("div", { class: "kb" });
    root.append(style, wrap);
    document.documentElement.append(host);
  }

  // ---------- Selection handling ----------
  function readSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const text = sel.toString().trim();
    if (!text || text.length > MAX_CHARS || !JP_RE.test(text)) return null;
    const range = sel.getRangeAt(0);
    const rects = range.getClientRects();
    const last = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    const all = range.getBoundingClientRect();
    if (!last || (last.width === 0 && last.height === 0)) return null;
    return {
      text,
      // document coordinates
      anchor: { x: last.right + window.scrollX, y: last.bottom + window.scrollY },
      box: {
        top: all.top + window.scrollY,
        bottom: all.bottom + window.scrollY,
        left: all.left + window.scrollX
      }
    };
  }

  function isInsideUs(e) {
    return host && e.composedPath().includes(host);
  }

  function showTrigger(sel) {
    ensureHost();
    hideTrigger();
    current = sel;
    trigger = h("button", {
      class: "kb-trigger",
      title: "Break down this Japanese text",
      "aria-label": "Break down this Japanese text",
      text: "助手",
      onmousedown: (e) => e.preventDefault(), // keep the page selection
      onclick: (e) => {
        e.stopPropagation();
        openPopup();
      }
    });
    const x = Math.min(sel.anchor.x + 4, window.scrollX + document.documentElement.clientWidth - 44);
    trigger.style.left = `${Math.max(window.scrollX + 4, x)}px`;
    trigger.style.top = `${sel.anchor.y + 4}px`;
    wrap.append(trigger);
  }

  function hideTrigger() {
    trigger?.remove();
    trigger = null;
  }

  function closePopup() {
    popup?.remove();
    popup = null;
    requestId++; // drop any in-flight result
    window.speechSynthesis?.cancel();
  }

  function hideAll() {
    hideTrigger();
    closePopup();
    current = null;
  }

  function onSelectionDone(e) {
    if (e && isInsideUs(e)) return;
    // Let the browser finish updating the selection first.
    setTimeout(() => {
      const sel = readSelection();
      if (sel) {
        if (popup) closePopup();
        showTrigger(sel);
      } else if (!popup) {
        hideTrigger();
      }
    }, 10);
  }

  document.addEventListener("mouseup", onSelectionDone, true);
  document.addEventListener("keyup", (e) => {
    if (e.key === "Escape") return hideAll();
    if (e.shiftKey || e.key === "Shift") onSelectionDone(e);
  }, true);
  document.addEventListener("mousedown", (e) => {
    if (!isInsideUs(e)) hideAll();
  }, true);

  // ---------- Popup ----------
  function positionPopup() {
    if (!popup || !current) return;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const w = popup.offsetWidth;
    const ph = popup.offsetHeight;
    const gap = 8;

    let left = current.box.left;
    left = Math.min(left, window.scrollX + vw - w - 8);
    left = Math.max(left, window.scrollX + 8);

    let top = current.box.bottom + gap;
    const spaceBelow = window.scrollY + vh - top;
    const spaceAbove = current.box.top - window.scrollY - gap;
    if (ph > spaceBelow && spaceAbove > spaceBelow) {
      top = Math.max(window.scrollY + 8, current.box.top - gap - ph);
    }
    popup.style.left = `${left}px`;
    popup.style.top = `${top}px`;
  }

  function speak(text) {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "ja-JP";
    const voice = synth.getVoices().find((v) => v.lang && v.lang.toLowerCase().startsWith("ja"));
    if (voice) u.voice = voice;
    synth.speak(u);
  }

  function buildShell(text) {
    const body = h("div", { class: "kb-body" });
    const card = h(
      "div",
      { class: "kb-popup", role: "dialog", "aria-label": "Jyosyu 助手" },
      h(
        "div",
        { class: "kb-header" },
        h("div", { class: "kb-logo", text: "助手" }),
        h("div", { class: "kb-title", text: "Jyosyu 助手" }),
        h("button", { class: "kb-icon-btn", title: "Listen", "aria-label": "Listen", onclick: () => speak(text) }, svgIcon(ICON_SPEAKER)),
        h("button", { class: "kb-icon-btn", title: "Close", "aria-label": "Close", onclick: hideAll }, svgIcon(ICON_CLOSE))
      ),
      body,
      h(
        "div",
        { class: "kb-footer" },
        h("span", { class: "kb-credit", text: "AI-generated · may contain errors" }),
        h(
          "a",
          {
            class: "kb-link",
            href: `https://jisho.org/search/${encodeURIComponent(text)}`,
            target: "_blank",
            rel: "noopener noreferrer"
          },
          "Open in Jisho",
          svgIcon(ICON_ARROW)
        )
      )
    );
    card.querySelector(".kb-link svg").style.cssText = "width:13px;height:13px";
    return { card, body };
  }

  function renderLoading(body, text) {
    body.replaceChildren(
      h(
        "div",
        { class: "kb-loading" },
        h("div", { class: "kb-skel", style: "width:40%;height:14px;margin-bottom:10px" }),
        h("div", { class: "kb-phrase " + phraseSize(text), text }),
        h("div", { class: "kb-skel", style: "width:75%;height:16px;margin:8px 0 22px" }),
        h("div", { class: "kb-skel", style: "width:100%;height:88px;margin-bottom:10px" }),
        h("div", { class: "kb-skel", style: "width:100%;height:88px" }),
        h("div", { class: "kb-loading-text", text: "Getting the breakdown…" })
      )
    );
  }

  function renderError(body, res) {
    const actions = [];
    if (res.code === "no_key" || res.code === "auth") {
      actions.push(h("button", { class: "kb-btn", text: "Open settings", onclick: () => browser.runtime.sendMessage({ type: "openOptions" }) }));
    } else {
      actions.push(h("button", { class: "kb-btn", text: "Try again", onclick: () => openPopup() }));
    }
    body.replaceChildren(h("div", { class: "kb-error" }, h("p", { text: res.error || "Something went wrong." }), ...actions));
  }

  function phraseSize(text) {
    const n = [...text].length;
    return n <= 6 ? "" : n <= 14 ? "medium" : "small";
  }

  function tag(text, extra) {
    return text ? h("span", { class: "kb-tag" + (extra ? " " + extra : ""), text }) : null;
  }

  function renderResult(body, d) {
    const words = Array.isArray(d.words) ? d.words : [];
    const kanji = Array.isArray(d.kanji) ? d.kanji : [];
    const single = words.length === 1 ? words[0] : null;

    const nodes = [];
    nodes.push(
      h(
        "div",
        { class: "kb-reading" },
        d.reading ? h("span", { class: "jp", text: d.reading }) : null,
        d.romaji ? h("span", { class: "romaji", text: d.romaji }) : null
      )
    );
    nodes.push(
      h(
        "div",
        { class: "kb-hero" },
        h("div", { class: "kb-phrase " + phraseSize(d.phrase || current.text), text: d.phrase || current.text }),
        single ? tag(single.jlpt, "jlpt") : null,
        single ? tag(single.part_of_speech) : null
      )
    );
    if (d.translation) nodes.push(h("div", { class: "kb-translation", text: d.translation }));
    if (single && single.dictionary_form && single.dictionary_form !== single.surface) {
      nodes.push(h("div", { class: "kb-reading", text: `Dictionary form: ${single.dictionary_form}` }));
    }
    if (d.notes) nodes.push(h("div", { class: "kb-notes", text: d.notes }));

    if (words.length > 1) {
      nodes.push(sectionHead("Words", `${words.length} words`));
      nodes.push(
        h(
          "div",
          { class: "kb-words" },
          words.map((w) =>
            h(
              "div",
              { class: "kb-word" },
              h(
                "div",
                { class: "kb-word-jp" },
                h("div", { class: "kb-word-surface", text: w.surface }),
                w.reading && w.reading !== w.surface ? h("div", { class: "kb-word-reading", text: w.reading }) : null
              ),
              h(
                "div",
                { class: "kb-word-info" },
                h("div", { class: "kb-word-meaning", text: w.meaning }),
                h(
                  "div",
                  { class: "kb-word-meta" },
                  tag(w.jlpt, "jlpt"),
                  tag(w.part_of_speech),
                  w.dictionary_form && w.dictionary_form !== w.surface ? tag(`→ ${w.dictionary_form}`) : null
                )
              )
            )
          )
        )
      );
    }

    if (kanji.length) {
      nodes.push(sectionHead("Kanji breakdown", `${kanji.length} character${kanji.length === 1 ? "" : "s"}`));
      nodes.push(h("div", { class: "kb-kanji" }, kanji.map(kanjiCard)));
    }

    body.replaceChildren(...nodes);
  }

  function sectionHead(title, count) {
    return h("div", { class: "kb-section-head" }, h("div", { class: "kb-section-title", text: title }), h("div", { class: "kb-section-count", text: count }));
  }

  function kanjiCard(k) {
    const stats = [k.stroke_count ? `${k.stroke_count} strokes` : null, k.jlpt || null].filter(Boolean).join(" · ");
    const on = (k.on_readings || []).join("・");
    const kun = (k.kun_readings || []).join("・");
    const parts = k.components || [];
    const partNodes = [];
    parts.forEach((p, i) => {
      if (i > 0) partNodes.push(h("span", { class: "kb-plus", text: "+" }));
      partNodes.push(h("span", { class: "kb-part" }, h("b", { text: p.character }), p.meaning));
    });
    return h(
      "div",
      { class: "kb-card" },
      h("div", { class: "kb-glyph", text: k.character }),
      h(
        "div",
        { class: "kb-card-main" },
        h("div", { class: "kb-card-top" }, h("div", { class: "kb-card-meaning", text: k.meaning }), stats ? h("div", { class: "kb-card-stats", text: stats }) : null),
        h(
          "dl",
          { class: "kb-readings" },
          on ? [h("dt", { text: "On" }), h("dd", { text: on })] : null,
          kun ? [h("dt", { text: "Kun" }), h("dd", { text: kun })] : null
        ),
        partNodes.length ? h("div", { class: "kb-parts" }, partNodes) : null
      )
    );
  }

  async function openPopup() {
    if (!current) return;
    ensureHost();
    hideTrigger();
    popup?.remove();
    const text = current.text;
    const { card, body } = buildShell(text);
    popup = card;
    wrap.append(popup);
    renderLoading(body, text);
    positionPopup();

    const id = ++requestId;
    let res;
    try {
      res = await browser.runtime.sendMessage({ type: "breakdown", text });
    } catch (e) {
      res = { ok: false, error: "The extension couldn't be reached. Reload the page and try again.", code: "runtime" };
    }
    if (id !== requestId || !popup) return; // closed or replaced meanwhile
    if (res && res.ok) {
      renderResult(body, res.data);
      const credit = popup.querySelector(".kb-credit");
      if (credit && res.provider) credit.textContent = `Generated by ${res.provider} · may contain errors`;
    }
    else renderError(body, res || {});
    positionPopup();
  }
})();
