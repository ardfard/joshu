// CSS for the in-page icon and popup. Injected into a shadow root so page styles can't leak in.
// Design tokens come from designs/popup.pen (pen.dev).
window.__KB_STYLES__ = `
:host { all: initial; }
* { box-sizing: border-box; margin: 0; padding: 0; }

.kb {
  --ink: #1C1917;
  --muted: #78716C;
  --line: #E7E5E4;
  --surface: #F5F5F4;
  --accent: #C2410C;
  --accent-soft: #FFF1E8;
  --white: #FFFFFF;
  --jp: "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", "Meiryo", sans-serif;
  --ui: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, var(--jp), sans-serif;
  font-family: var(--ui);
  color: var(--ink);
  font-size: 14px;
  line-height: 1.4;
  -webkit-font-smoothing: antialiased;
}

/* Floating trigger icon */
.kb-trigger {
  position: absolute;
  height: 26px; padding: 0 7px;
  border: none; border-radius: 7px;
  background: var(--accent); color: var(--white);
  font: 700 12.5px/26px var(--jp); letter-spacing: 0.02em; white-space: nowrap;
  text-align: center;
  cursor: pointer;
  box-shadow: 0 2px 8px #0000002E;
  transition: transform .12s ease;
  z-index: 2;
}
.kb-trigger:hover { transform: scale(1.08); }
.kb-trigger:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }

/* Popup card */
.kb-popup {
  position: absolute;
  width: 380px;
  max-width: calc(100vw - 16px);
  max-height: min(560px, calc(100vh - 16px));
  display: flex; flex-direction: column;
  background: var(--white);
  border: 1px solid var(--line);
  border-radius: 12px;
  box-shadow: 0 12px 32px #0000001F, 0 2px 6px #0000000F;
  overflow: hidden;
  z-index: 3;
}

.kb-header {
  display: flex; align-items: center; gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--line);
  flex-shrink: 0;
}
.kb-logo {
  height: 22px; padding: 0 5px; border-radius: 5px;
  background: var(--accent); color: var(--white);
  font: 700 11.5px/22px var(--jp); text-align: center; white-space: nowrap;
}
.kb-title { font-weight: 600; font-size: 14px; flex: 1; }
.kb-icon-btn {
  width: 28px; height: 28px; border: none; border-radius: 6px;
  background: transparent; color: var(--muted);
  display: inline-flex; align-items: center; justify-content: center;
  cursor: pointer;
}
.kb-icon-btn:hover { background: var(--surface); color: var(--ink); }
.kb-icon-btn svg { width: 17px; height: 17px; }

.kb-body { padding: 18px 16px 16px; overflow-y: auto; flex: 1; }

.kb-reading { color: var(--muted); font-size: 14px; display: flex; gap: 10px; flex-wrap: wrap; }
.kb-reading .jp { font-family: var(--jp); }
.kb-reading .romaji { font-style: italic; }

.kb-hero { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; margin: 4px 0 6px; }
.kb-phrase { font: 700 36px/1.2 var(--jp); letter-spacing: 0.01em; word-break: break-all; }
.kb-phrase.medium { font-size: 26px; }
.kb-phrase.small { font-size: 19px; font-weight: 600; }

.kb-tag {
  display: inline-block; padding: 3px 8px; border-radius: 4px;
  font-size: 11.5px; font-weight: 600; white-space: nowrap;
  background: var(--surface); color: var(--muted);
}
.kb-tag.jlpt { background: var(--accent-soft); color: var(--accent); }

.kb-translation { font-size: 15px; margin-bottom: 4px; }
.kb-notes {
  margin-top: 10px; padding: 9px 11px; border-radius: 8px;
  background: var(--accent-soft); color: var(--ink); font-size: 12.5px;
}

.kb-section-head {
  display: flex; justify-content: space-between; align-items: baseline;
  margin: 20px 0 10px;
}
.kb-section-title { font-size: 11px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
.kb-section-count { font-size: 11.5px; color: var(--muted); }

/* Words list */
.kb-words { border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.kb-word { display: flex; gap: 12px; padding: 9px 12px; border-top: 1px solid var(--line); }
.kb-word:first-child { border-top: none; }
.kb-word-jp { min-width: 72px; flex-shrink: 0; }
.kb-word-surface { font: 600 17px/1.25 var(--jp); }
.kb-word-reading { font: 11.5px/1.3 var(--jp); color: var(--muted); }
.kb-word-info { flex: 1; min-width: 0; }
.kb-word-meaning { font-size: 13px; }
.kb-word-meta { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.kb-word-meta .kb-tag { font-size: 10.5px; padding: 2px 6px; }

/* Kanji cards */
.kb-kanji { display: flex; flex-direction: column; gap: 10px; }
.kb-card {
  display: flex; gap: 14px; padding: 12px;
  border: 1px solid var(--line); border-radius: 8px;
  background: var(--white);
}
.kb-card:hover { background: var(--surface); }
.kb-glyph {
  width: 64px; height: 64px; flex-shrink: 0;
  border: 1px solid var(--line); border-radius: 6px; background: var(--white);
  font: 500 38px/62px var(--jp); text-align: center;
}
.kb-card-main { flex: 1; min-width: 0; }
.kb-card-top { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
.kb-card-meaning { font-weight: 600; font-size: 14.5px; }
.kb-card-stats { font-size: 11.5px; color: var(--muted); white-space: nowrap; }
.kb-readings { display: grid; grid-template-columns: 34px 1fr; gap: 3px 8px; margin-top: 6px; font-size: 13px; }
.kb-readings dt { color: var(--muted); font-size: 11.5px; font-weight: 600; line-height: 19px; }
.kb-readings dd { font-family: var(--jp); }
.kb-parts { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 8px; }
.kb-part {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 2px 7px; border: 1px solid var(--line); border-radius: 4px;
  background: var(--white); font-size: 11.5px; color: var(--muted);
}
.kb-part b { font: 600 13px/1.3 var(--jp); color: var(--accent); }
.kb-plus { color: var(--muted); font-size: 11px; }

.kb-footer {
  display: flex; justify-content: space-between; align-items: center;
  gap: 12px; padding: 10px 16px; border-top: 1px solid var(--line);
  background: var(--surface); font-size: 12px; color: var(--muted);
  flex-shrink: 0;
}
.kb-link { color: var(--accent); font-weight: 600; text-decoration: none; white-space: nowrap; display: inline-flex; gap: 4px; align-items: center; }
.kb-link:hover { text-decoration: underline; }

/* Loading + error states */
.kb-loading { padding: 4px 0; }
.kb-skel { background: var(--surface); border-radius: 6px; animation: kb-pulse 1.2s ease-in-out infinite; }
@keyframes kb-pulse { 50% { opacity: .5; } }
.kb-loading-text { color: var(--muted); font-size: 12.5px; margin-top: 14px; }

.kb-error { padding: 4px 0; }
.kb-error p { font-size: 13.5px; margin-bottom: 12px; }
.kb-btn {
  border: none; border-radius: 6px; padding: 7px 12px;
  background: var(--accent); color: var(--white);
  font: 600 12.5px var(--ui); cursor: pointer;
}
.kb-btn.secondary { background: var(--surface); color: var(--ink); margin-left: 6px; }
`;
