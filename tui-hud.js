// tui-hud: Spotify drawn like a TUI, still used like Spotify. One mono face at one size, box-drawing
// panes with titles and status in their borders, Nerd Font glyphs for icons, [ bracket ] buttons, ░▒▓ dither
// instead of gradients, the terminal's ANSI palette by meaning, no tweening (things that appear or vanish dissolve through the dither). Pictures (covers, headers, Canvas
// video) stay sharp, just framed. audio-hud is docked as pane [4] above the player bar.
// Colours: huewire's (--spice-*), plus its 16 ANSI colours read from the audio-hud server (/theme).
// Safe to evaluate again (node dev.mjs): it removes its previous instance first.
(async function tuiHud() {
  const ID = "tui-hud";
  const HUD_URL = localStorage.getItem(`${ID}:url`) || "http://127.0.0.1:7787/?embed=1";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  while (!document.querySelector("#global-nav-bar") || !window.Spicetify?.Platform || !Spicetify.Player) await sleep(100);

  window.__tuiHud?.dispose?.();
  const off = [];
  const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); off.push(() => t.removeEventListener(ev, fn, o)); };

  // ---------- circuit breaker: nothing here may ever be able to spin ----------
  // Every observer callback and every timer / frame handler that writes to the DOM runs through guard(): more than
  // `limit` calls within one second means a feedback loop, and the whole extension disposes itself (all observers
  // disconnected, timers and frames cancelled, CSS removed) instead of freezing Spotify. After that, everything is a no-op.
  let dead = false, disposed = false, disposeFn = null;
  const hits = new Map();
  const runaway = (name, limit = 300) => {
    if (dead) return true;
    const t = performance.now();
    let h = hits.get(name);
    if (!h || t - h.t > 1000) hits.set(name, h = { t, n: 0 });
    if (++h.n <= limit) return false;
    console.error(`[tui-hud] runaway ${name}: disabling`);
    try { disposeFn?.(); } catch (e) { console.error("[tui-hud] dispose failed", e); }
    dead = true;
    return true;
  };
  const guard = (name, fn, limit) => function (...a) { return runaway(name, limit) ? undefined : fn.apply(this, a); };
  // timers and frames that dispose can always cancel (and that do nothing once it has run)
  const timers = new Set(), frames_ = new Set();
  const later = (name, fn, ms) => { const g = guard(name, fn); const t = setTimeout(() => { timers.delete(t); g(); }, ms); timers.add(t); return t; };
  const cancel = (t) => { clearTimeout(t); timers.delete(t); };
  const nextFrame = (name, fn) => { const g = guard(name, fn); const r = requestAnimationFrame(() => { frames_.delete(r); g(); }); frames_.add(r); return r; };

  // ---------- dither: 8×8 Bayer ordered dither, one dot = 2 device pixels so it stays crisp ----------
  // A vertical ramp done exactly: the dots of threshold level t (1 in every 8×8 cell) are lit wherever the ramp is
  // above t, i.e. down to (1 − t) of the height. 64 levels, each switching at its own height = no bands, and as
  // pure SVG (no viewBox, % heights) it fits any box at any size.
  const P = Math.max(1, Math.round(2 * devicePixelRatio)) / devicePixelRatio;
  const BAYER = (() => { // 8×8 index matrix, values 0..63
    let m = [[0]];
    for (let n = 1; n < 8; n *= 2) m = [0, 1].flatMap((by) => m.map((row, y) => [0, 1].flatMap((bx) => row.map((v) => 4 * v + [[0, 2], [3, 1]][by][bx]))));
    return m;
  })();
  const LEVELS = BAYER.flatMap((row, y) => row.map((v, x) => ({ x, y, t: (v + 0.5) / 64 })));
  const dithers = new Map();
  // kind: "fade" (fill at the top → nothing at the bottom), "rise" (the reverse), or a number = even coverage
  const dither = (kind, fill = "#000") => {
    const key = `${fill}|${kind}`;
    if (!dithers.has(key) && typeof kind === "number") { // even coverage: one pattern holding every dot below the level
      const dots = LEVELS.filter(({ t }) => t < kind).map(({ x, y }) => `<rect x='${x * P}' y='${y * P}' width='${P}' height='${P}' fill='${fill}'/>`).join("");
      dithers.set(key, `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='100%' height='100%'><defs><pattern id='p' width='${8 * P}' height='${8 * P}' patternUnits='userSpaceOnUse'>${dots}</pattern></defs><rect width='100%' height='100%' fill='url(#p)'/></svg>`)}")`);
    }
    if (!dithers.has(key)) {
      let defs = "", body = "";
      LEVELS.forEach(({ x, y, t }, i) => {
        const span = kind === "fade" ? [0, 1 - t] : kind === "rise" ? [t, 1 - t] : t < kind ? [0, 1] : null;
        if (!span || span[1] <= 0) return;
        defs += `<pattern id='p${i}' width='${8 * P}' height='${8 * P}' patternUnits='userSpaceOnUse'><rect x='${x * P}' y='${y * P}' width='${P}' height='${P}' fill='${fill}'/></pattern>`;
        body += `<rect y='${+(span[0] * 100).toFixed(3)}%' width='100%' height='${+(span[1] * 100).toFixed(3)}%' fill='url(#p${i})'/>`;
      });
      dithers.set(key, `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='100%' height='100%'><defs>${defs}</defs>${body}</svg>`)}")`);
    }
    return dithers.get(key);
  };
  const M_LIGHT = dither(0.25);

  // ---------- icons: Nerd Font (Material Design) glyphs instead of Spotify's SVGs ----------
  // [selector of the element that gets the glyph, codepoint, px, extra css]
  const NOW = '[data-testid="now-playing-bar"]';
  const ICONS = [
    ['[data-testid="control-button-skip-back"]', 0xF04AE, 20],
    ['[data-testid="control-button-skip-forward"]', 0xF04AD, 20],
    ['[data-encore-id="buttonPrimary"][aria-label^="Pause"] > span', 0xF03E4, 20],
    ['[data-encore-id="buttonPrimary"]:not([aria-label^="Pause"]) > span', 0xF040A, 20],
    ['button[aria-label*="Shuffle"]', 0xF049D, 18],
    ['button[aria-label^="Disable Shuffle"], button[aria-label*="Smart Shuffle"]', 0xF049D, 18],
    ['[data-testid="control-button-repeat"]', 0xF0456, 18],
    ['[data-testid="control-button-repeat"][aria-checked="true"]', 0xF0456, 18],
    ['[data-testid="control-button-repeat"][aria-checked="mixed"]', 0xF0458, 18],
    ['[data-testid="lyrics-button"]', 0xF0370, 18],
    ['[data-testid="control-button-queue"]', 0xF0CB8, 18],
    [`${NOW} button[aria-label^="Connect to a device"]`, 0xF0D38, 18],
    ['[data-testid="volume-bar-toggle-mute-button"]', 0xF057E, 18],
    ['[data-testid="volume-bar-toggle-mute-button"][aria-label="Unmute"]', 0xF0581, 18],
    ['[data-testid="pip-toggle-button"]', 0xF0E57, 18],
    ['[data-testid="fullscreen-mode-button"]', 0xF0293, 18],
    ['button[aria-label="Add to Liked Songs"], button[aria-label="Save to Your Library"], button[aria-label="Add to playlist"][aria-checked="false"]', 0xF0419, 18],
    ['button[aria-label="Add to playlist"][aria-checked="true"], button[aria-label="Remove from Your Library"]', 0xF05E0, 18, "color: var(--tui-hot) !important;"],
    ['button[aria-label^="Hide in this"]', 0xF0377, 18],
    ['button[aria-label="Download"]', 0xF0CDC, 18],
    ['button[aria-label^="Remove download"]', 0xF0CDB, 18, "color: var(--tui-hot) !important;"],
    ['button[aria-label^="More options"], button[aria-label="More"]', 0xF01D8, 18],
    ['button[aria-label="Copy link to Song"]', 0xF0339, 18],
    ['button[aria-label="Expand Now Playing view"]', 0xF0616, 18],
    ['button[aria-label="Hide Now Playing view"]', 0xF10AB, 18],
    ['#global-nav-bar button[aria-label="Go back"]', 0xF0141, 22],
    ['#global-nav-bar button[aria-label="Go forward"]', 0xF0142, 22],
    ['#global-nav-bar button[aria-label="Home"]', 0xF06A1, 22],
    ['#global-nav-bar button[aria-label="Browse"]', 0xF018C, 20],
    ['#global-nav-bar button[aria-label="What\'s New"]', 0xF009C, 20],
    ['#global-nav-bar button[aria-label="Listening activity"]', 0xF000F, 20],
    ['#global-nav-bar button[aria-label="Clear search field"]', 0xF0156, 18],
    ['#global-nav-bar form > div:first-child[class*="icon__icon"]', 0xF0349, 20],
    ['#Desktop_LeftSidebar_Id button[aria-label="Open Your Library"], #Desktop_LeftSidebar_Id button[aria-label="Collapse Your Library"]', 0xF1A22, 22],
    ['#Desktop_LeftSidebar_Id button[aria-label="Create"]', 0xF0415, 20],
    ['button[aria-label="audio-hud"]', 0xF147D, 18],
  ];
  // The Nerd Font's glyphs are not centred in their advance box or in the line box (their ink hangs right / sits high), so
  // each icon is shifted by what its own ink says: horizontally ink centre vs advance centre, vertically ink centre vs the
  // middle of the line box (line-height 1, ascent / descent rounded the way layout does). Measured with canvas at 16x.
  const LINE_FIX = 0.55; // px: what the model above misses (measured on screen, see the pixel checks)
  const shiftCache = new Map();
  const glyphShift = (cp, px) => {
    const key = `${cp}|${px}`;
    if (shiftCache.has(key)) return shiftCache.get(key);
    let out = "0 0";
    try {
      const ctx = document.createElement("canvas").getContext("2d");
      const fam = '"JetBrainsMono Nerd Font", "JetBrainsMono NF", "Symbols Nerd Font", "JetBrainsMono Nerd Font Mono", "JetBrainsMono NFM", "JetBrains Mono", ui-monospace, monospace'; // = --tui-icon (the stylesheet is not in yet)
      const ch = String.fromCodePoint(cp), K = 16;
      ctx.font = `400 ${px}px ${fam}`;
      const m0 = ctx.measureText(ch), A = Math.round(m0.fontBoundingBoxAscent), D = Math.round(m0.fontBoundingBoxDescent);
      ctx.font = `400 ${px * K}px ${fam}`;
      const m = ctx.measureText(ch);
      if (m.actualBoundingBoxRight + m.actualBoundingBoxLeft > 0) {
        const inkX = (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2 / K, adv = m0.width / 2;
        const base = (px - (A + D)) / 2 + A, inkY = base + (m.actualBoundingBoxDescent - m.actualBoundingBoxAscent) / 2 / K;
        out = `${+(adv - inkX).toFixed(2)}px ${+(px / 2 - inkY + LINE_FIX).toFixed(2)}px`;
      }
    } catch { /* keep no shift */ }
    shiftCache.set(key, out);
    return out;
  };
  const iconCss = ICONS.map(([sel, cp, px, extra = ""]) => {
    const sels = sel.split(/,\s*(?![^()]*\))/);
    // (Spotify's buttons keep a flex gap for the hidden icon's empty wrapper: it would push the glyph off-centre)
    return `${sels.map((s) => `${s} svg`).join(",")} { display: none !important; }\n` +
      (/>\s*span$/.test(sel) ? "" : `${sels.join(",")} { column-gap: 0 !important; }\n`) +
      `${sels.map((s) => `${s}::before`).join(",")} { content: "\\${cp.toString(16)}" !important; position: static !important;
        display: inline-block !important; font: 400 ${px}px/1 var(--tui-icon) !important; width: auto !important; height: auto !important;
        border: 0 !important; background: none !important; inset: auto !important; translate: ${glyphShift(cp, px)}; ${extra} }`;
  }).join("\n");

  // ---------- dissolve: what appears or vanishes goes through the dither, 16 Bayer steps, not a fade ----------
  const DIS_MS = 180;
  const FRAMES = (levels) => levels.map((k, i) => `${+(i * 100 / levels.length).toFixed(3)}% { -webkit-mask-image: ${k >= 16 ? "none" : dither(k / 16)}; mask-image: ${k >= 16 ? "none" : dither(k / 16)}; animation-timing-function: steps(1, end); }`).join("\n");
  const RANGE = (a, b) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => a + Math.sign(b - a) * i);
  // popups dissolve in by CSS alone: an animation runs when the element is inserted (or shown), never on a re-render
  const POPUPS = '#context-menu, [role="menu"], .main-contextMenu-menu, [role="tooltip"], #search-dropdown, [role="dialog"]';
  const dissolveCss = `
:root { --tui-dis: ${DIS_MS}ms; }
@keyframes tui-dissolve-in { ${FRAMES(RANGE(1, 16))}\n100% { -webkit-mask-image: none; mask-image: none; } }
@keyframes tui-dissolve-out { ${FRAMES(RANGE(15, 0))}\n100% { -webkit-mask-image: ${dither(0)}; mask-image: ${dither(0)}; } }
@media (prefers-reduced-motion: no-preference) {
  .tui-in, ${POPUPS} { animation: tui-dissolve-in var(--tui-dis) linear backwards !important;
    -webkit-mask-size: 100% 100%; mask-size: 100% 100%; -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat; }
  .tui-out { animation: tui-dissolve-out var(--tui-dis) linear forwards !important;
    -webkit-mask-size: 100% 100%; mask-size: 100% 100%; -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat; }
  /* sticky header: the band keeps its colour and the title stays up while it dissolves out */
  #main-view .main-topBar-background.tui-leaving { background-color: var(--tui-bar-c) !important; }
  [data-testid="topbar-content"].tui-out > * { visibility: visible !important; opacity: 1 !important; }
}
`;

  // ---------- look ----------
  // readability backings: the page's own (shaded) colour where it has one (set on #main-view by topBar), else the plain bg
  const BACK = "var(--tui-page-dark, var(--tui-bg))";
  const BACKHI = `color-mix(in srgb, ${BACK} 80%, var(--tui-fg))`;
  const css = `
:root {
  --tui-font: "JetBrainsMono Nerd Font Mono", "JetBrainsMono NFM", "JetBrains Mono", ui-monospace, monospace;
  --tui-icon: "JetBrainsMono Nerd Font", "JetBrainsMono NF", "Symbols Nerd Font", var(--tui-font);
  --tui-fs: 13px;
  --tui-bg: var(--spice-main);
  --tui-fg: var(--spice-text);
  --tui-dim: var(--spice-subtext);
  --tui-line: color-mix(in srgb, var(--spice-subtext) 38%, var(--spice-main));
  --tui-hot: var(--spice-button);
  --tui-sel: var(--spice-highlight);
  /* ANSI, by meaning (filled from huewire's scheme when the HUD server is up) */
  --tui-red: var(--spice-notification-error); --tui-green: var(--spice-button); --tui-yellow: var(--spice-text);
  --tui-blue: var(--spice-text); --tui-magenta: var(--spice-text); --tui-cyan: var(--spice-text);
  --tui-m-light: ${M_LIGHT};
  --tui-hud-h: ${Number(localStorage.getItem(`${ID}:h`)) || 200}px;
  --panel-gap: 10px;
}

/* ---- type: one mono face, one size; hierarchy from weight, colour and markers ---- */
body, body *:not(svg):not(svg *) { font-family: var(--tui-font) !important; letter-spacing: 0 !important; }
body { font-variant-numeric: tabular-nums; }
body [class*="encore-text-"]:not([class*="headline"]), body p, body li, body input, body button { font-size: var(--tui-fs) !important; line-height: 1.5 !important; }
[data-testid="entityTitle"] h1, h1[class*="headline"] {
  font-size: clamp(28px, 3.2vw, 52px) !important; line-height: 1.05 !important; font-weight: 800 !important; text-transform: lowercase; }
#main-view h2, .Root__right-sidebar-peek h2 {
  font-size: var(--tui-fs) !important; line-height: 1.5 !important; font-weight: 700 !important; text-transform: lowercase;
  color: var(--tui-yellow) !important; border-left: 3px solid var(--tui-hot); padding-left: 1ch !important; }
.Root__right-sidebar-peek h2 { width: fit-content; background: var(--tui-bg); padding-right: 1ch !important; }
#main-view h2 *, .Root__right-sidebar-peek h2 * { color: inherit !important; font-size: inherit !important; }
[role="columnheader"] { text-transform: lowercase; color: var(--tui-dim) !important; }
input, textarea { caret-color: var(--tui-hot); caret-shape: block; }

/* ---- ANSI by meaning ---- */
a[href^="/artist/"], a[href^="spotify:artist:"] { color: var(--tui-cyan) !important; }
a[href^="/album/"], a[href^="spotify:album:"] { color: var(--tui-magenta) !important; }
[aria-label="Explicit"], [title="Explicit"] { background: transparent !important; color: var(--tui-red) !important; border: 1px solid var(--tui-red) !important; }
[data-testid="tracklist-row"] [aria-colindex="1"], [data-testid="playback-position"], [data-testid="playback-duration"] { color: var(--tui-dim) !important; }

/* ---- shape: square, flat, no shadows, no motion ---- */
*, *::before, *::after { border-radius: 0 !important; transition: none !important; }
body *:not(img):not(video):not(canvas) { box-shadow: none !important; text-shadow: none !important; }
body *:not(img):not(video) { backdrop-filter: none !important; }

/* ---- gradients → ░▒▓ (elements are tagged by the scan below) ---- */
[data-tui-dith] { background-image: var(--tui-dimg) !important; background-color: var(--tui-dbg) !important; }
/* (the scan sets --tui-dimg / --tui-dbg on each one; see "gradients → dither") */
/* the colour-independent form, for positioned elements without a ::before: the element is the bottom colour and a
   pseudo-element holds the top colour behind one cached black mask, so a recolour is two custom properties and no new image */
[data-tui-d2] { isolation: isolate; background-image: none !important; background-color: var(--tui-dbg) !important; }
[data-tui-d2]::before { content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none; background: var(--tui-dot);
  -webkit-mask: ${dither("fade")} 0 0/100% 100% no-repeat; mask: ${dither("fade")} 0 0/100% 100% no-repeat; }
[data-tui-d2="rise"]::before { -webkit-mask-image: ${dither("rise")}; mask-image: ${dither("rise")}; }

/* ---- panes: box-drawing frames (drawn by .tui-frame, on top), title and status in the border ---- */
.Root > div[data-tui-grid] {
  background: var(--tui-bg) !important;
  grid-template:
    "top-banner top-banner top-banner"
    "global-nav global-nav global-nav"
    "left-sidebar main-view right-sidebar" 1fr
    "tui-hud tui-hud tui-hud" auto
    "now-playing-bar now-playing-bar now-playing-bar" / auto 1fr !important;
}
[data-tui-pane] { position: relative; overflow: visible !important; background: var(--tui-bg) !important; border: 0 !important; }
#Desktop_LeftSidebar_Id > nav, #Desktop_LeftSidebar_Id > nav > div, #main-view > :not(header):not(.tui-frame), .Root__right-sidebar-peek,
.Root__right-sidebar-peekContent, [data-testid="now-playing-bar"] { background: var(--tui-bg) !important; }
.tui-frame { position: absolute; inset: 0; z-index: 4; pointer-events: none; border: 1px solid var(--tui-line); }
.tui-frame span { position: absolute; padding: 0 1ch; background: var(--tui-bg); white-space: nowrap;
  font: 11px/1 var(--tui-font) !important; color: var(--tui-dim); }
.tui-frame .t { top: -0.5em; left: 1.5ch; }
.tui-frame .t b { color: var(--tui-fg); font-weight: 700; }
.tui-frame .f { bottom: -0.5em; right: 1.5ch; }
.tui-frame .f:empty { display: none; }
.tui-frame.top-status .f { bottom: auto; top: -0.5em; }
[data-tui-pane]:focus-within > .tui-frame { border-color: var(--tui-hot); }
[data-tui-pane]:focus-within > .tui-frame .t, [data-tui-pane]:focus-within > .tui-frame .t b { color: var(--tui-hot); }
.LayoutResizer__resize-bar { opacity: 0; }

/* ---- the HUD pane ---- */
#${ID} { grid-area: tui-hud; height: var(--tui-hud-h); min-height: 0; display: flex; }
#${ID}.collapsed { display: none; }
#${ID} iframe { flex: 1; width: 100%; height: 100%; border: 0; background: var(--tui-bg); margin: 2px 4px; }
#${ID} .msg { margin: auto; color: var(--tui-dim); font: 12px var(--tui-font); white-space: pre; }
#${ID} .msg b { color: var(--tui-hot); font-weight: 600; }
#${ID} .grip { position: absolute; left: 0; right: 0; top: -6px; height: 10px; cursor: ns-resize; z-index: 8; }

/* ---- the main pane's sticky header: shown exactly when its title is (JS sets .tui-solid), never half-visible;
   the 60 % black layer is folded into its colour */
#main-view .main-topBar-background { opacity: 1 !important; background-color: transparent !important; background-image: none !important; }
#main-view .main-topBar-background.tui-solid { background-color: var(--tui-bar-c) !important; background-image: none !important; }
#main-view .main-topBar-overlay { background: transparent !important; }

/* ---- top bar: a prompt, not a pill ---- */
#global-nav-bar input, #global-nav-bar form > div, #global-nav-bar [role="search"] * { background: transparent !important; }
#global-nav-bar form, #global-nav-bar [role="search"] { position: relative; border: 1px solid var(--tui-line) !important; background: var(--tui-bg) !important; }
#global-nav-bar form:focus-within { border-color: var(--tui-hot) !important; }
/* the prompt line: glyph 1ch in from the border, text 1ch after it; divider + browse key with even 1ch padding */
#global-nav-bar form > div:first-child[class*="icon__icon"] { position: absolute !important; display: flex !important; align-items: center;
  justify-content: flex-start; left: calc(1ch + 2.5px) !important; top: 0 !important; bottom: 0 !important; width: auto !important; height: auto !important;
  transform: none !important; padding: 0 !important; margin: 0 !important; }
#global-nav-bar form > div:first-child[class*="icon__icon"] > button { padding: 0 !important; margin: 0 !important; width: 20px !important;
  height: auto !important; display: flex; align-items: center; justify-content: center; }
#global-nav-bar form input { padding-left: calc(2ch + 22.5px) !important; }
#global-nav-bar form > div[class*="icon__icon"]:not(:first-child) { position: absolute !important; right: 0 !important; top: 0 !important; bottom: 0 !important;
  width: auto !important; height: auto !important; transform: none !important; display: flex !important; align-items: center; padding: 0 !important; margin: 0 !important; }
#global-nav-bar form > div[class*="icon__icon"]:not(:first-child) > div { display: flex !important; align-items: center; height: 24px;
  padding: 0 1ch !important; margin: 0 !important; }
#global-nav-bar form > div[class*="icon__icon"]:not(:first-child) button[aria-label="Browse"] { padding: 0 !important; margin: 0 !important; width: 20px !important;
  height: 20px !important; display: flex; align-items: center; justify-content: center; }
#global-nav-bar form:focus-within > div:first-child::before { color: var(--tui-hot); }
#global-nav-bar input::placeholder { color: var(--tui-dim); }
#global-nav-bar button { background: transparent !important; }
#global-nav-bar #search-dropdown { background: var(--tui-bg) !important; border: 1px solid var(--tui-line) !important;
  border-top-color: var(--tui-hot) !important; }
#global-nav-bar #search-dropdown [aria-selected="true"] { background: var(--tui-sel) !important; }

/* ---- controls: keys and brackets instead of discs and pills ---- */
[data-encore-id="buttonPrimary"] > span {
  background: var(--tui-bg) !important; color: var(--tui-hot) !important; border: 1px solid var(--tui-hot) !important; }
[data-encore-id="buttonPrimary"]:hover > span { background: var(--tui-hot) !important; color: var(--tui-bg) !important; transform: none !important; }
[data-encore-id="buttonTertiary"]:hover { color: var(--tui-fg) !important; background: transparent !important; }
[data-encore-id="buttonSecondary"] { border: 0 !important; background: transparent !important; color: var(--tui-fg) !important;
  padding-inline: 0 !important; min-block-size: 0 !important; }
[data-encore-id="buttonSecondary"]::before { content: "[ " !important; position: static !important; border: 0 !important;
  background: none !important; color: var(--tui-dim); inset: auto !important; }
[data-encore-id="buttonSecondary"]::after { content: " ]" !important; position: static !important; border: 0 !important;
  background: none !important; color: var(--tui-dim); inset: auto !important; }
[data-encore-id="buttonSecondary"]:hover { color: var(--tui-hot) !important; transform: none !important; }
[data-encore-id="chip"] { display: inline-flex !important; align-items: center; height: auto !important; min-block-size: 0 !important; background: ${BACK} !important; color: var(--tui-dim) !important; }
[data-encore-id="chip"] > span { background: transparent !important; color: inherit !important; padding-inline: 4px !important; }
[data-encore-id="chip"]::before { content: "["; color: var(--tui-line); }
[data-encore-id="chip"]::after { content: "]"; color: var(--tui-line); }
[data-encore-id="chip"]:hover { color: var(--tui-fg) !important; }
[data-encore-id="chip"][aria-checked="true"], [data-encore-id="chip"][aria-checked="true"] > span { color: var(--tui-hot) !important; }
[data-encore-id="chip"][aria-checked="true"]::before, [data-encore-id="chip"][aria-checked="true"]::after { color: var(--tui-hot); }
${iconCss}
/* the transport keys sit one device pixel low in their 28px boxes (measured): lift the glyph by half of this margin */
${NOW} [data-testid="player-controls"] button::before, ${NOW} [data-testid="player-controls"] button > span::before { margin-bottom: 0.8px !important; }
${NOW} button[aria-label*="Shuffle"]::before, ${NOW} button[data-testid="control-button-repeat"]::before { margin-bottom: 1.6px !important; }
[data-testid="action-bar-row"] [data-encore-id="buttonPrimary"][aria-label^="Pause"] > span::before { font-size: 30px !important; translate: ${glyphShift(0xF03E4, 30)} !important; }
[data-testid="action-bar-row"] [data-encore-id="buttonPrimary"]:not([aria-label^="Pause"]) > span::before { font-size: 30px !important; translate: ${glyphShift(0xF040A, 30)} !important; }

/* ---- lists: compact rows, inverse cursor ---- */
[data-testid="tracklist-row"] { height: 42px !important; border-left: 2px solid transparent; }
[data-testid="tracklist-row"]:hover, [role="row"]:hover [data-testid="tracklist-row"] { border-left-color: var(--tui-hot); }
[role="row"][aria-selected="true"] [data-testid="tracklist-row"] { background: color-mix(in srgb, var(--tui-hot) 18%, var(--tui-bg)) !important; }
.main-trackList-trackListHeader, [data-tui-thead] {
  background: var(--tui-bg) !important; border-bottom: 1px dashed var(--tui-line) !important; }

/* ---- pictures stay sharp; they just get a frame ---- */
/* text that sits on a header photo (artist pages) goes in a box, like a label drawn on an image */
#main-view[data-tui-photo] .main-view-container .main-entityHeader-headerText > * {
  width: fit-content !important; max-width: 100%; background: ${BACK}; padding: 0 1ch !important; margin: 0 !important; }
#main-view[data-tui-photo] .main-view-container [data-testid="adaptiveEntityTitle"] { white-space: nowrap; }
/* small text and keys on a dithered header or action row get a solid backing, so the dots never run through glyphs */
.main-entityHeader-headerText > [data-tui-sub] { width: fit-content !important; max-width: 100%; background: ${BACK}; padding: 0 1ch !important; }
[data-testid="action-bar-row"] button:not([data-encore-id="buttonPrimary"]) { background: ${BACK} !important; box-sizing: border-box;
  height: 32px !important; min-height: 0 !important; padding-block: 0 !important; padding-inline: 4px !important; display: inline-flex !important; align-items: center; justify-content: center; }
[data-testid="action-bar-row"] button:not([data-encore-id="buttonPrimary"]):hover { background: ${BACKHI} !important; }
[data-testid="action-bar-row"] [data-encore-id="buttonPrimary"] > span, [data-testid="topbar-content"] [data-encore-id="buttonPrimary"] > span { background: ${BACK} !important; }
[data-testid="action-bar-row"] [data-encore-id="buttonPrimary"]:hover > span, [data-testid="topbar-content"] [data-encore-id="buttonPrimary"]:hover > span { background: var(--tui-hot) !important; }
[data-testid="action-bar-row"] button[aria-label="Search in playlist"] { width: 32px !important; padding: 0 !important; }
/* the glyph keys of the action row are one size: 32px squares */
${ICONS.filter(([sel]) => sel.startsWith("button[")).flatMap(([sel]) => sel.split(/,\s*(?![^()]*\))/)).map((s) => `[data-testid="action-bar-row"] ${s}`).join(",\n")} { width: 32px !important; min-width: 0 !important; padding: 0 !important; }
/* the Explore thumbnail: a 32px square, its picture / loop filling it exactly, clipped, no rounded frame */
[data-testid="action-bar-row"] button[data-testid="watch-feed-entity-button"][aria-label] { box-sizing: border-box; position: relative; display: block !important; width: 32px !important; height: 32px !important;
  min-height: 0 !important; padding: 0 !important; overflow: hidden !important; border: 1px solid var(--tui-line) !important; background: ${BACK} !important; }
[data-testid="action-bar-row"] button[data-testid="watch-feed-entity-button"] > div:first-child { display: none !important; }
[data-testid="action-bar-row"] button[data-testid="watch-feed-entity-button"] > div:not(:first-child) { position: absolute !important; inset: 0 !important; width: auto !important; height: auto !important;
  margin: 0 !important; padding: 0 !important; overflow: hidden !important; transform: none !important; }
[data-testid="action-bar-row"] button[data-testid="watch-feed-entity-button"] :is(img, video) { position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important;
  max-width: none !important; object-fit: cover !important; transform: none !important; margin: 0 !important; }
[data-testid="action-bar-row"] button[data-testid="watch-feed-entity-button"] > div:not(:first-child) > div { position: absolute !important; inset: 0 !important; display: flex !important; align-items: center; justify-content: center; }
img, video { outline-offset: -1px; }
[data-testid="tracklist-row"] img, [data-testid="cover-art-container"], [data-testid="cover-art-slot"],
.Root__right-sidebar-peek video, .main-entityHeader-imageContainer, [data-testid="playlist-image"] { outline: 1px solid var(--tui-line); }

/* ---- cards: cells that invert on hover ---- */
[data-encore-id="card"], .main-card-card { background: transparent !important; border: 1px solid transparent; }
[data-encore-id="card"]:hover, .main-card-card:hover { border-color: var(--tui-line); }
.view-homeShortcutsGrid-shortcut { background: ${BACK} !important; outline: 1px solid var(--tui-line); }

/* ---- the player bar: cover in a cell, keycaps, block meters ---- */
/* the frame hugs the bar, 12px below the HUD's border so the [5] label sits in clear space */
[data-tui-pane="5"] > .tui-frame { inset: 12px 8px 4px; }
${NOW} { position: relative; top: 4px; }
/* cover: a 1px box with a 3px gap round the picture, like an image placed in a terminal cell */
${NOW} [data-testid="cover-art-container"] { box-sizing: border-box; width: 58px !important; height: 58px !important; padding: 3px;
  border: 1px solid var(--tui-line); outline: 0 !important; background: var(--tui-bg); }
${NOW} [data-testid="cover-art-container"] > div, ${NOW} [data-testid="cover-art-container"] button, ${NOW} [data-testid="cover-art-container"] img {
  width: 100% !important; height: 100% !important; display: block; }
${NOW} [data-testid="cover-art-container"] img { object-fit: cover; }
/* title: play-state glyph in the accent, bold; artist stays cyan */
${NOW} [data-testid="now-playing-widget-v2"] a[href^="/album/"], ${NOW} [data-testid="now-playing-widget-v2"] a[href^="/album/"] * {
  color: var(--tui-fg) !important; font-weight: 700 !important; }
${NOW} [data-testid="now-playing-widget-v2"] a[href^="/album/"]::before { content: "\\f03e4"; font: 400 16px/1 var(--tui-icon); color: var(--tui-hot);
  margin-right: 1ch; display: inline-block; vertical-align: -2px; }
${NOW}[data-tui-play="1"] [data-testid="now-playing-widget-v2"] a[href^="/album/"]::before { content: "\\f040a"; }
${NOW}:not([data-tui-play]) [data-testid="now-playing-widget-v2"] a[href^="/album/"]::before { display: none; }
${NOW} [data-testid="now-playing-widget-v2"] a { text-decoration: none !important; }
/* keycaps: transport and the right-hand keys */
${NOW} [data-testid="player-controls"] button, ${NOW} button[data-testid="lyrics-button"], ${NOW} button[data-testid="control-button-queue"],
${NOW} button[aria-label^="Connect to a device"], ${NOW} button[data-testid="pip-toggle-button"], ${NOW} button[data-testid="fullscreen-mode-button"], ${NOW} button[aria-label="audio-hud"] {
  box-sizing: border-box; display: inline-flex !important; align-items: center; justify-content: center; padding: 0 !important; margin: 0 !important;
  border: 1px solid var(--tui-line) !important; background: var(--tui-bg) !important; color: var(--tui-fg) !important; min-width: 0 !important; min-block-size: 0 !important; }
${NOW} [data-testid="player-controls"] button { width: 28px !important; height: 28px !important; margin: 0 3px !important; }
${NOW} button[data-testid="lyrics-button"], ${NOW} button[data-testid="control-button-queue"], ${NOW} button[aria-label^="Connect to a device"],
${NOW} button[data-testid="pip-toggle-button"], ${NOW} button[data-testid="fullscreen-mode-button"], ${NOW} button[aria-label="audio-hud"] { width: 26px !important; height: 26px !important; margin: 0 2px !important; }
${NOW} [data-testid="player-controls"] button:hover, ${NOW} button[data-testid="lyrics-button"]:hover, ${NOW} button[data-testid="control-button-queue"]:hover,
${NOW} button[aria-label^="Connect to a device"]:hover, ${NOW} button[data-testid="pip-toggle-button"]:hover, ${NOW} button[data-testid="fullscreen-mode-button"]:hover,
${NOW} button[aria-label="audio-hud"]:hover { background: var(--tui-sel) !important; color: var(--tui-fg) !important; }
/* inverted: play/pause always, shuffle / repeat / toggles while on */
${NOW} button[data-testid="control-button-playpause"], ${NOW} button[data-testid="control-button-playpause"]:hover { background: var(--tui-hot) !important; border-color: var(--tui-hot) !important; }
${NOW} button[data-testid="control-button-playpause"] > span { background: transparent !important; border: 0 !important; color: var(--tui-bg) !important;
  width: 100% !important; height: 100% !important; display: flex !important; align-items: center; justify-content: center; padding: 0 !important; }
${NOW} button[data-testid="control-button-playpause"]:hover > span { background: transparent !important; color: var(--tui-bg) !important; }
${NOW} button[data-testid="control-button-playpause"]:hover { background: var(--tui-sel) !important; }
${NOW} button[data-testid="control-button-playpause"]:hover > span { color: var(--tui-hot) !important; }
${NOW} button[aria-label^="Disable Shuffle"], ${NOW} button[aria-label*="Smart Shuffle"], ${NOW} button[data-testid="control-button-repeat"][aria-checked="true"],
${NOW} button[data-testid="control-button-repeat"][aria-checked="mixed"], ${NOW} button[data-testid="lyrics-button"][data-active="true"], ${NOW} button[data-testid="control-button-queue"][data-active="true"],
${NOW} button[data-testid="pip-toggle-button"][data-active="true"], ${NOW} button[aria-label="audio-hud"][data-active="true"],
${NOW} button[aria-label^="Connect to a device"][data-active="true"] { background: var(--tui-hot) !important; border-color: var(--tui-hot) !important; color: var(--tui-bg) !important; }
${NOW} button[aria-label^="Disable Shuffle"]:hover, ${NOW} button[aria-label*="Smart Shuffle"]:hover, ${NOW} button[data-testid="control-button-repeat"][aria-checked="true"]:hover,
${NOW} button[data-testid="control-button-repeat"][aria-checked="mixed"]:hover, ${NOW} button[data-testid="lyrics-button"][data-active="true"]:hover, ${NOW} button[data-testid="control-button-queue"][data-active="true"]:hover,
${NOW} button[data-testid="pip-toggle-button"][data-active="true"]:hover, ${NOW} button[aria-label="audio-hud"][data-active="true"]:hover { background: var(--tui-sel) !important; color: var(--tui-hot) !important; }
${NOW} [data-testid="volume-bar-toggle-mute-button"] { background: transparent !important; border: 0 !important; }
/* meters: 12px boxes (the end caps) holding the segmented cells */
[data-testid="progress-bar"] { --progress-bar-height: 8px !important; }
${NOW} [data-testid="progress-bar"] { box-sizing: border-box; height: 12px !important; border: 1px solid var(--tui-line); }
${NOW} [data-testid="progress-bar-background"] { left: 2px !important; right: 2px !important; top: 1px !important; width: auto !important; }
${NOW} [data-testid="volume-bar"] > div:not(:first-child) { width: 96px !important; flex: none; }
[data-testid="progress-bar-background"], [data-testid="volume-bar"] [class*="background"] {
  height: 8px !important; background: transparent !important;
  -webkit-mask: repeating-linear-gradient(90deg, #000 0 5px, transparent 5px 7px); }
[data-testid="progress-bar-background"] > div, [data-testid="volume-bar"] [class*="background"] > div {
  background: color-mix(in srgb, var(--tui-dim) 35%, transparent) !important; }
[data-testid="progress-bar-background"] > div > div, [data-testid="volume-bar"] [class*="background"] > div > div {
  background: var(--tui-hot) !important; }
[data-testid="progress-bar-handle"] { display: none !important; }
[data-testid="playback-position"], [data-testid="playback-duration"] { font-size: var(--tui-fs) !important; white-space: nowrap; }
[data-testid="playback-position"], [data-testid="playback-duration"] { display: block !important; width: auto !important; min-width: 7ch; flex: none; position: static !important; line-height: 12px !important; }
[data-testid="playback-position"] { text-align: right; }
[data-testid="playback-position"]::before, [data-testid="playback-duration"]::before { content: "["; }
[data-testid="playback-position"]::after, [data-testid="playback-duration"]::after { content: "]"; }
[data-testid="playback-position"] > *, [data-testid="playback-duration"] > * { display: inline !important; width: auto !important; height: auto !important; position: static !important; inset: auto !important; transform: none !important; }
${NOW} [data-testid="volume-bar"] { display: flex; align-items: center; width: auto !important; }
${NOW} [data-testid="volume-bar"]::after { content: attr(data-tui-vol); color: var(--tui-dim); margin-left: 1ch; min-width: 3ch; text-align: left; order: 3; }

/* ---- scrollbars: a ░ track and a solid thumb ---- */
.os-scrollbar-track { position: relative; background: transparent !important; }
.os-scrollbar-track::before { content: ""; position: absolute; inset: 0; background: var(--tui-line); -webkit-mask: var(--tui-m-light) 0 0/100% 100%; }
.os-scrollbar-handle { position: relative; z-index: 1; background: var(--tui-dim) !important; }
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-thumb { background: var(--tui-dim); }

/* ---- menus / tooltips: boxes ---- */
#context-menu > ul, [role="menu"], .main-contextMenu-menu, [role="tooltip"], .encore-dark-theme [role="dialog"] {
  background: var(--tui-bg) !important; border: 1px solid var(--tui-line) !important; }
[role="menuitem"]:focus { background: var(--tui-sel) !important; }
${dissolveCss}`;
  const style = document.createElement("style");
  style.id = `${ID}-css`;
  style.textContent = css;
  document.head.appendChild(style);

  // ---------- ANSI palette from huewire (via the HUD server, which already serves it to the HUD) ----------
  let themeText = "";
  async function pollTheme() {
    try {
      const txt = await (await fetch(new URL("/theme", HUD_URL), { cache: "no-store" })).text();
      if (txt === themeText) return;
      themeText = txt;
      const s = JSON.parse(txt)?.ghostty?.schemes;
      const g = s && (s.single ?? (matchMedia("(prefers-color-scheme: dark)").matches ? s.dark : s.light) ?? Object.values(s)[0]);
      const a = g?.ansi;
      if (!Array.isArray(a) || a.length < 8) return;
      const root = document.documentElement.style;
      // the bright half where the theme has one: it reads better as text on the background
      const pick = (n) => a[n + 8] || a[n];
      for (const [k, n] of [["red", 1], ["green", 2], ["yellow", 3], ["blue", 4], ["magenta", 5], ["cyan", 6]]) root.setProperty(`--tui-${k}`, pick(n));
    } catch { /* server down: keep the fallbacks */ }
  }

  // ---------- gradients → dither: find them by computed style (Spotify's class names are hashed) ----------
  let seen = new WeakSet();
  const COLOR = /rgba?\([^)]*\)/g;
  const rgba = (c) => { const p = (c.match(/rgba?\(([^)]*)\)/)?.[1] ?? "").split(/[\s,/]+/).filter(Boolean).map(Number); return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, p.length > 3 ? p[3] : 1]; };
  const over = (t, b) => { // t composited over b, both [r,g,b,a]
    const a = t[3] + b[3] * (1 - t[3]);
    if (a < 1e-3) return [0, 0, 0, 0];
    return [0, 1, 2].map((i) => (t[i] * t[3] + b[i] * b[3] * (1 - t[3])) / a).concat(a);
  };
  const cssColor = ([r, g, b, a]) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${+a.toFixed(3)})`;
  const firstGradient = (bi) => { // the text of the first linear-gradient(...) (parentheses balanced)
    const i = bi.indexOf("linear-gradient(");
    if (i < 0) return "";
    let d = 0;
    for (let j = i + 15; j < bi.length; j++) { if (bi[j] === "(") d++; else if (bi[j] === ")" && --d === 0) return bi.slice(i, j + 1); }
    return "";
  };
  // The dither lives in custom properties that a stylesheet rule applies (see css): React rewrites an element's
  // inline background-color when Spotify recolours the page (Home follows the hovered shortcut), which would replace
  // inline declarations of ours, but it leaves custom properties alone.
  const touched = new Set();
  const stats = { fast: 0, full: 0, bar: 0, tintScans: 0, ramp: 0 }; // handler counters (window.__tuiHud.stats)
  const styleMo = new MutationObserver(guard("styleMo", (ms) => { // Spotify rewrote a touched element's inline style: update it
    for (const m of ms) if (touched.has(m.target)) redo.add(m.target);
    // one run per frame. An element we know the gradient of, whose colour is Spotify's inline one, only needs that
    // colour read again (no computed style, no layout); anything else is classified afresh
    if (redo.size && !redoRaf) redoRaf = nextFrame("redo", () => {
      redoRaf = 0; const l = [...redo]; redo.clear();
      for (const el of l) {
        if (!el.isConnected) continue;
        const f = info.get(el);
        if (f && el.style.backgroundColor) { stats.fast++; recolour(el, f); } else { stats.full++; classify(el, true); }
      }
      entityRamp();
      topBar();
    });
  }));
  const info = new WeakMap(); // el → { c0, c1 (the gradient's first and last stop), inline, kind, dot, bg } for the fast path
  const curBg = new WeakMap(); // el → the fill colour we last put on it (what its computed background-color reads as)
  const redo = new Set();
  let redoRaf = 0;
  const put = (el, img, col) => {
    el.style.setProperty("--tui-dimg", img);
    el.style.setProperty("--tui-dbg", col);
    if (!touched.has(el)) { touched.add(el); styleMo.observe(el, { attributes: true, attributeFilter: ["style"] }); }
    el.dataset.tuiDith = "";
    delete el.dataset.tuiD2; info.delete(el); curBg.set(el, col);
    el.style.removeProperty("--tui-dot");
    styleMo.takeRecords(); // our own writes are not news
  };
  // the colour-independent form: element = bg, ::before = dots; writes only what changed
  const put2 = (el, f, kind, dot, bg) => {
    if (f.dot !== dot) { el.style.setProperty("--tui-dot", dot); f.dot = dot; }
    if (f.bg !== bg) { el.style.setProperty("--tui-dbg", bg); f.bg = bg; curBg.set(el, bg); }
    if (f.kind !== kind) { el.dataset.tuiD2 = kind; f.kind = kind; }
    if (!touched.has(el)) { touched.add(el); styleMo.observe(el, { attributes: true, attributeFilter: ["style"] }); }
    if ("tuiDith" in el.dataset) { delete el.dataset.tuiDith; el.style.removeProperty("--tui-dimg"); }
    styleMo.takeRecords();
  };
  // a gradient's two end colours over the element's fill: dots of one on the other (fade: top dots on bottom; rise: bottom dots on top)
  function recolour(el, f) {
    const ov = ramps.get(el);
    if (ov) return put2(el, f, "fade", cssColor(ov.top), cssColor(ov.bot)); // a piece of the entity ramp: its colours are ours
    const base = rgba(el.style.backgroundColor);
    const top = over(f.c0, base), bot = over(f.c1, base);
    if (top[3] >= bot[3]) put2(el, f, "fade", cssColor(top), cssColor(bot));
    else put2(el, f, "rise", cssColor(bot), cssColor(top));
  }
  const unput = (el) => {
    el.style.removeProperty("--tui-dimg");
    el.style.removeProperty("--tui-dbg");
    el.style.removeProperty("--tui-dot");
    touched.delete(el);
    info.delete(el);
    delete el.dataset.tuiDith;
    delete el.dataset.tuiD2;
  };
  // a gradient's top and bottom colours (over the element's own fill) become one colour dithered over the other:
  // lighting on a fill, a header fading into the page and a dark text-overlay on a picture all come out right
  function classify(el, again) {
    if (ramps.has(el)) return; // a piece of the entity ramp (entityRamp below owns its colours)
    if (!again && seen.has(el)) return;
    seen.add(el);
    // a rescan: read Spotify's own gradient and colour (the page colour may have changed), so lift ours for a moment
    const lifted = touched.has(el) && ("tuiDith" in el.dataset || "tuiD2" in el.dataset);
    if (lifted) { delete el.dataset.tuiDith; delete el.dataset.tuiD2; }
    const cs = getComputedStyle(el), bi = cs.backgroundImage, own = cs.backgroundColor;
    const base = rgba(own);
    const done = (img, col = own) => put(el, img, col);
    if (!bi.includes("linear-gradient(")) { if (lifted) unput(el); return; }
    const photo = bi.match(/url\("https?:[^"]+"\)/);
    if (photo) return done(photo[0]); // overlay off, the picture stays sharp
    // the shade laid over a header photo (artist pages): off too; the text gets its own box instead (css)
    if (el.parentElement?.querySelector(':scope > [data-testid="background-image"]')) return done("none");
    const g = firstGradient(bi), cols = g.match(COLOR) ?? [];
    const vertical = !/linear-gradient\((?:in \w+,\s*)?(to (?!bottom)|\d)/.test(g) || /180deg/.test(g);
    if (cols.length < 2 || !vertical || el.getBoundingClientRect().height < 32) return done("none");
    const top = over(rgba(cols[0]), base), bot = over(rgba(cols[cols.length - 1]), base);
    // a positioned element without a ::before of its own can draw the dither from a pseudo-element (two colours + a
    // shared mask); a static one (its pseudo would sit in the wrong box) or one using ::before keeps the inline SVG
    const pe = cs.position !== "static" && ["none", "normal"].includes(getComputedStyle(el, "::before").content);
    if (pe) {
      const f = { c0: rgba(cols[0]), c1: rgba(cols[cols.length - 1]), inline: !!el.style.backgroundColor, kind: "", dot: "", bg: "" };
      info.set(el, f);
      el.style.removeProperty("--tui-dimg");
      return recolour2(el, f, top, bot);
    }
    return top[3] >= bot[3] ? done(dither("fade", cssColor(top)), cssColor(bot)) : done(dither("rise", cssColor(bot)), cssColor(top));
  }
  const recolour2 = (el, f, top, bot) => top[3] >= bot[3] ? put2(el, f, "fade", cssColor(top), cssColor(bot)) : put2(el, f, "rise", cssColor(bot), cssColor(top));
  // ---------- entity pages: one long Bayer ramp from the header's colour to the page ----------
  // Spotify draws the header as a fill (+ lighting / dark overlay layers) and, right under it, a second layer (the action
  // bar band) that fades to the page: two dithers with a seam and a colour step between them. Here the pair is found
  // (header + the band whose top is the header's bottom), and each piece gets its segment of ONE linear ramp
  // (colour at its top / at its bottom, drawn by the usual two-colour dither), overlays inside the header get no dots.
  // Pieces are found by structure and rect, never by class; the colours come from Spotify's own header colour.
  const ramps = new WeakMap(); // el → { top, bot } colours forced on a dither piece
  const rampSet = new Set();
  const hexRgba = (h) => { const m = String(h).trim().match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(m[2] ? parseInt(m[2], 16) / 255 : 1) : null; };
  const spotifyFill = (e) => { // the colour Spotify gives a header layer: its inline fill, else its --background-base
    const c = rgba(e.style.backgroundColor || "");
    if (e.style.backgroundColor && c[3] > 0.9) return c;
    const b = hexRgba(e.style.getPropertyValue("--background-base"));
    return b && b[3] > 0.9 ? b : null;
  };
  const CLEAR = [0, 0, 0, 0];
  function putRamp(el, top, bot) {
    let f = info.get(el);
    if (!f) { f = { c0: top, c1: bot, inline: false, kind: "", dot: "", bg: "" }; info.set(el, f); seen.add(el); }
    ramps.set(el, { top, bot }); rampSet.add(el);
    put2(el, f, "fade", cssColor(top), cssColor(bot));
  }
  function entityRamp() {
    stats.ramp++;
    const mv = document.querySelector("#main-view");
    const now = new Set();
    try {
      const eh = mv?.querySelector('[data-testid="entity-header"]');
      const photo = mv?.querySelector('[data-testid="background-image"]');
      // the header: the entity header, or on photo pages the shade over the picture (that one stays unshaded)
      const shade = !eh && photo ? photo.parentElement.querySelector(":scope > [data-tui-dith]") : null;
      const head = eh ?? shade;
      if (head) {
        const hr = head.getBoundingClientRect();
        const P = rgba(getComputedStyle(mv).backgroundColor);
        // the fill: an absolute layer of the header carrying Spotify's header colour
        let fillEl = null, T = null;
        if (eh) for (const c of eh.children) {
          const r = c.getBoundingClientRect();
          if (r.width > 300 && r.height >= hr.height * 0.9 && getComputedStyle(c).position === "absolute" && (T = spotifyFill(c))) { fillEl = c; break; }
        }
        // the band: an absolute dithered layer whose top is the header's bottom
        let band = null;
        for (const c of mv.querySelectorAll("main [data-tui-d2]")) {
          if (head.contains(c)) continue;
          const r = c.getBoundingClientRect();
          if (r.width > 300 && r.height > 60 && r.height < 500 && Math.abs(r.top - hr.bottom) <= 3 && getComputedStyle(c).position === "absolute") { band = c; break; }
        }
        T = T ?? (band ? spotifyFill(band) ?? rgba(band.style.getPropertyValue("--background-base")) : null);
        if (T && T[3] > 0.9 && P[3] > 0.9 && band) {
          const br = band.getBoundingClientRect();
          const y0 = fillEl ? hr.top : br.top, span = Math.max(1, br.bottom - y0);
          const at = (y) => [0, 1, 2].map((i) => T[i] + (P[i] - T[i]) * Math.min(1, Math.max(0, (y - y0) / span))).concat(1);
          if (fillEl) {
            const mid = at(hr.bottom);
            putRamp(fillEl, T, mid); curBg.set(fillEl, T); // (the page tint reads the fill's colour: Spotify's, not the ramp's)
            for (const c of eh.children) if (c !== fillEl && (c.hasAttribute("data-tui-d2") || c.hasAttribute("data-tui-dith") || rampSet.has(c)) && getComputedStyle(c).position === "absolute") putRamp(c, CLEAR, CLEAR);
            putRamp(band, mid, P);
          } else putRamp(band, over([T[0], T[1], T[2], 0.7], P), P); // under a photo / overscroll layer: Spotify's own 70 % tint, which is what lies above it
          now.add(band); if (fillEl) { now.add(fillEl); for (const c of eh.children) if (rampSet.has(c)) now.add(c); }
        }
      }
    } catch { /* keep what we had */ }
    for (const el of [...rampSet]) if (!now.has(el)) { // no longer part of a ramp (new page): back to the plain scan
      rampSet.delete(el); ramps.delete(el);
      if (el.isConnected) { seen.delete(el); classify(el, true); }
    }
    styleMo.takeRecords();
  }
  // structure tags, set here instead of :has() in the stylesheet (a :has() is re-evaluated by every forced style recalc)
  const tagged = new Set();
  const tag = (el, a, on_) => { if (on_) { if (!el.hasAttribute(a)) { el.setAttribute(a, ""); tagged.add(el); } } else if (el.hasAttribute(a)) el.removeAttribute(a); };
  function tagStructure() {
    const g = grid();
    if (g?.parentElement?.classList.contains("Root")) tag(g, "data-tui-grid", true);
    for (const h of document.querySelectorAll('[role="columnheader"]')) { const p = h.closest('[role="row"]')?.parentElement; if (p?.getAttribute("role") === "presentation") tag(p, "data-tui-thead", true); }
    for (const t of document.querySelectorAll(".main-entityHeader-headerText")) for (const c of t.children) tag(c, "data-tui-sub", !c.querySelector("h1"));
    for (const e of [...tagged]) if (!e.isConnected) tagged.delete(e);
  }
  const SCAN = "div, section, header, a";
  let pending = new Set(), scanTimer = 0;
  const flush = guard("flush", () => {
    scanTimer = 0;
    const roots = pending; pending = new Set();
    tagStructure();
    for (const n of roots) {
      if (!n.isConnected || n.closest?.(`[role="row"], #${ID}`)) continue;
      classify(n);
      for (const el of n.querySelectorAll(SCAN)) if (!el.closest('[role="row"]')) classify(el);
    }
    entityRamp();
    probeSoon();
  });
  const queueScan = (n) => { if (n.nodeType === 1) pending.add(n); if (!scanTimer) scanTimer = later("scan", flush, 250); };
  const rootEl = document.querySelector(".Root") ?? document.body;
  const mo = new MutationObserver(guard("mo", (ms) => { for (const m of ms) for (const n of m.addedNodes) queueScan(n); }, 600));
  mo.observe(rootEl, { childList: true, subtree: true });
  queueScan(rootEl);

  // ---------- dissolve runtime: classes that play the animation, always taken off again ----------
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const live = new Map(); // element → { t: timer, cls: [classes to remove] }
  const endDissolve = (el) => { const st = live.get(el); if (!st) return; cancel(st.t); el.classList.remove(...st.cls); live.delete(el); };
  // dir "in" | "out"; extra = classes kept for the duration; after() runs when the dissolve is over (at once if motion is reduced)
  function dissolve(el, dir, { extra = [], after } = {}) {
    if (!el) return;
    endDissolve(el);
    if (reduced.matches) { after?.(); return; }
    void el.offsetWidth; // restart the animation if one was cut short
    const cls = [dir === "in" ? "tui-in" : "tui-out", ...extra];
    el.classList.add(...cls);
    live.set(el, { cls, t: later("dissolve-end", () => { endDissolve(el); after?.(); }, DIS_MS + 20) });
  }
  // ---------- hover → dissolve, for everything ----------
  // Spotify's hover rules are read from its own stylesheets (hashed class names are used live, never stored): every
  // :hover / :focus-within rule that REVEALS something (opacity, visibility, display, width) becomes "play tui-dissolve-in
  // when it shows", and the host's [data-tui-leave] (one delegated pointer listener) holds the target while
  // tui-dissolve-out plays. A target counts only if a probe finds it really hidden at rest. Hover HIGHLIGHTS (rows, cards,
  // list items, menu items, library items) get a dithered background that steps through 16 coverage levels (only the
  // background, never the text). Hover scale / rotate bumps are removed: no motion but dissolves.
  const HL_HOSTS = [
    '[data-testid="tracklist-row"]', ".main-trackList-trackListRow", '[data-encore-id="card"]', ".main-card-card",
    '[data-encore-id="listRow"]', '[role="menuitem"]', '#global-nav-bar #search-dropdown [role="option"]',
    '#Desktop_LeftSidebar_Id [role="row"][aria-setsize]',
  ];
  // what the sheet walker cannot see: hosts that are not the hovered element's ancestor in the rule (:has), and things
  // Spotify reveals from script. [selector, declarations that show it]
  const HAND = [
    ['[data-npv-root]:is(:hover, :focus-within) button[aria-label="Hide Now Playing view"]', "opacity: 1"],
    ['[data-npv-root]:is(:hover, :focus-within) button[aria-label="Copy link to Song"]', "opacity: 1"],
    ['[data-encore-id="listRow"]:hover button[aria-label="More"]', "opacity: 1"],
    ['.main-trackList-trackListHeader:hover button[aria-label="Change visible columns"]', "opacity: 1"],
    [".main-trackList-trackListRow:hover:not(.main-trackList-disabled) .main-trackList-rowImagePlayButton", "opacity: 1"],
    [".main-card-cardContainer:hover .main-card-PlayButtonContainer", "opacity: 1; transform: translateY(0)"],
    [".view-homeShortcutsGrid-shortcut:hover .view-homeShortcutsGrid-PlayButtonContainer", "opacity: 1"],
  ];
  // Home's shortcut tiles: the page recolours itself on every hover there (Spotify's own restyle is already ~50 ms), so
  // their highlight is the same colour but switches at once: an animation on top of that stutters
  const HL_STATIC = [".view-homeShortcutsGrid-shortcut"];
  const BUMP_KILL = '[data-encore-id^="button"]:is(:hover, :active), .main-entityHeader-imageContainer:is(:hover, :active)';
  const NO_ON = ':not([aria-checked="true"])';
  const PSEUDO = /:is\(\s*(?::hover|:focus-within|\[data-hovered(?:="true")?\])(?:\s*,\s*(?::hover|:focus-within|\[data-hovered(?:="true")?\]))*\s*\)|:hover|:focus-within|\[data-hovered(?:="true")?\]/g;
  const strip = (x) => x.replace(PSEUDO, "");
  const REST = /:(?:hover|active|focus-visible|focus-within|focus)(?![-\w])|:has\(|::/;
  const splitTop = (str) => { const out = []; let d = 0, cur = ""; for (const ch of str) { if (ch === "(" || ch === "[") d++; else if (ch === ")" || ch === "]") d--; if (ch === "," && d === 0) { out.push(cur.trim()); cur = ""; } else cur += ch; } if (cur.trim()) out.push(cur.trim()); return out; };
  const okSel = (x) => { try { return CSS.supports(`selector(${x})`); } catch { return false; } };
  const cands = new Map(); // "host rest" → { inSel, outSel, host, target, decl, kinds, state: "" | "yes" | "no" }
  const kills = new Set();
  const sheetsDone = new WeakSet();
  const COPY = ["opacity", "visibility", "display", "transform", "translate", "scale", "width", "max-width", "margin-inline-start", "margin-inline-end", "margin-left", "margin-right", "position"];
  const revealKinds = (st) => {
    const k = new Set();
    if (st.opacity !== "" && parseFloat(st.opacity) >= 0.99) k.add("o");
    if (st.visibility === "visible") k.add("v");
    if (st.display && st.display !== "none" && st.display !== "contents") k.add("d");
    for (const w of [st.width, st.maxWidth]) if (w && w !== "auto" && !/^0(?![.\d])/.test(w) && w !== "none") k.add("w");
    return k;
  };
  const isBump = (st) => {
    const t = st.transform;
    if (t && /scale|rotate/.test(t) && !/translate|matrix/.test(t) && !/^scale\(\s*1\s*\)$/.test(t.trim())) return true;
    for (const v of [st.scale, st.rotate]) if (v && v !== "none" && v !== "1") return true;
    return false;
  };
  function addCand(part, st, kinds) {
    PSEUDO.lastIndex = 0;
    let m, last = null;
    while ((m = PSEUDO.exec(part))) last = m;
    if (!last) return;
    let before = part.slice(0, last.index), after = part.slice(last.index + last[0].length);
    // the pseudo may sit mid-compound (.row:hover:not(.x) .btn): the rest of that compound belongs to the host
    let d = 0, i = 0;
    for (; i < after.length; i++) { const ch = after[i]; if (ch === "(" || ch === "[") d++; else if (ch === ")" || ch === "]") d--; else if (d === 0 && /[\s>+~]/.test(ch)) break; }
    if (i >= after.length || !before.trim()) return;
    before += after.slice(0, i); after = after.slice(i);
    const host = strip(before).trim(), rest = strip(after);
    if (REST.test(host + rest)) return;
    if (/os-scrollbar|progress-bar|progressBar/i.test(host + rest)) return; // scrollbars and the meters are not hover reveals (the theme draws them itself)
    const key = `${host}|${rest}`;
    if (cands.has(key)) return;
    const inSel = `${part}${NO_ON}`, outSel = `${host}[data-tui-leave]${rest}${NO_ON}`, target = host + rest;
    if (!okSel(inSel) || !okSel(outSel) || !okSel(host) || !okSel(target)) return;
    let decl = "";
    for (const p of COPY) { const v = st.getPropertyValue(p); if (v) decl += `${p}: ${v} !important; `; }
    cands.set(key, { inSel, outSel, host, target, decl, kinds, state: "" });
  }
  function walkRules(rules) {
    for (const r of rules) {
      if (r.selectorText !== undefined) {
        const sel = r.selectorText;
        if (!/:hover|:focus-within|:active|data-hovered/.test(sel)) continue;
        const st = r.style, kinds = revealKinds(st), bump = !kinds.size && isBump(st);
        if (!kinds.size && !bump) continue;
        for (const part of splitTop(sel)) {
          if (part.includes("::") || part.includes(":has(")) continue;
          if (bump) { if (/:hover|:active|data-hovered/.test(part) && okSel(part)) kills.add(part); continue; }
          if (/:hover|:focus-within|data-hovered/.test(part)) addCand(part, st, kinds);
        }
        continue;
      }
      if (!r.cssRules) continue;
      if (r.media && !matchMedia(r.media.mediaText).matches) continue;
      if (window.CSSSupportsRule && r instanceof CSSSupportsRule && !CSS.supports(r.conditionText)) continue;
      if (window.CSSContainerRule && r instanceof CSSContainerRule) continue;
      walkRules(r.cssRules);
    }
  }
  function walkSheets() {
    for (const sh of document.styleSheets) {
      if (sheetsDone.has(sh) || sh.ownerNode?.id?.startsWith(ID)) continue;
      let rules; try { rules = sh.cssRules; } catch { sheetsDone.add(sh); continue; } // cross-origin
      if (!rules) continue;
      sheetsDone.add(sh);
      try { walkRules(rules); } catch { /* a sheet we cannot read */ }
    }
    for (const [sel, decl] of HAND) {
      addCand(sel, { getPropertyValue: (p) => (decl.match(new RegExp(`(?:^|;)\\s*${p}\\s*:\\s*([^;]+)`)) ?? [])[1] ?? "" }, new Set(["o"]));
    }
    probeDirty = true;
  }
  // really hidden at rest? (one computed-style look at what the selector matches now; nothing matching = not known yet)
  const hiddenNow = (el, kinds) => {
    const cs = getComputedStyle(el);
    return parseFloat(cs.opacity) < 0.05 || cs.visibility === "hidden" || cs.display === "none" || (kinds.has("w") && el.offsetWidth === 0);
  };
  let probeDirty = true, probeAt = 0;
  function probeHover() {
    probeAt = performance.now(); probeDirty = false;
    let changed = false;
    for (const c of cands.values()) {
      if (c.state === "yes") continue;
      let els; try { els = document.querySelectorAll(c.target); } catch { c.state = "no"; continue; }
      if (!els.length) { c.state = ""; continue; }
      let hid = false, n = 0;
      for (const el of els) { if (hiddenNow(el, c.kinds)) { hid = true; break; } if (++n >= 8) break; }
      c.state = hid ? "yes" : "no";
      if (hid) { changed = true; for (const el of els) if (hiddenNow(el, c.kinds)) { c.el0 = el; break; } }
    }
    if (changed) applyDis();
  }
  // ---- the highlight dissolve: 8×8 Bayer tiles of the selection colour, 16 coverage levels ----
  const selColor = () => getComputedStyle(document.documentElement).getPropertyValue("--spice-highlight").trim() || "#555555";
  const tileCache = new Map();
  const tile = (k, fill) => { // k/16 of the 8×8 cell lit: one tiny repeating tile, not a full-size image
    const key = `${k}|${fill}`;
    if (!tileCache.has(key)) {
      const d = LEVELS.filter(({ t }) => t < k / 16).map(({ x, y }) => `M${+(x * P).toFixed(3)} ${+(y * P).toFixed(3)}h${+P.toFixed(3)}v${+P.toFixed(3)}h-${+P.toFixed(3)}z`).join("");
      tileCache.set(key, `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${+(8 * P).toFixed(3)}' height='${+(8 * P).toFixed(3)}'><path fill='${fill}' d='${d}'/></svg>`)}")`);
    }
    return tileCache.get(key);
  };
  const HL_STEPS = 4; // coverage steps of the highlight dissolve (each is one restyle of the host: fewer = cheaper on a busy page)
  const HL_FRAMES = (dir, fill) => Array.from({ length: HL_STEPS }, (_, i) => {
    const k = (dir === "in" ? i + 1 : HL_STEPS - 1 - i) * 16 / HL_STEPS; // coverage in sixteenths
    const body = k >= 16 ? "--tui-hl: var(--tui-sel); --tui-hli: none;" : k <= 0 ? "--tui-hl: transparent; --tui-hli: none;" : `--tui-hl: transparent; --tui-hli: ${tile(k, fill)};`;
    return `${+(i * 100 / HL_STEPS).toFixed(3)}% { ${body} animation-timing-function: steps(1, end); }`;
  }).join("\n");
  let disKey = "";
  function applyDis() {
    const fill = selColor();
    const yes = [...cands.values()].filter((c) => c.state === "yes");
    // a target inside another target of the same host (play container → its button) is masked with the outer one only
    for (const c of yes) c.nested = yes.some((o) => o !== c && o.host === c.host && o.el0 && c.el0 && o.el0 !== c.el0 && o.el0.contains(c.el0));
    const key = `${fill}|${HL_STEPS}|${yes.map((c) => c.inSel + (c.nested ? "n" : "")).join("\n")}|${kills.size}|${P}`;
    if (key === disKey) return;
    disKey = key;
    const HLS = HL_HOSTS.map((h) => `${h}:hover`).join(",\n");
    const HLS_ALL = [...HL_HOSTS, ...HL_STATIC].map((h) => `${h}:hover`).join(",\n");
    const HLO = HL_HOSTS.map((h) => `${h}[data-tui-leave]`).join(",\n");
    const MASK = "-webkit-mask-size: 100% 100%; mask-size: 100% 100%; -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;";
    const kill = [...kills, BUMP_KILL].filter(okSel);
    // (registered, not inheriting: animating them restyles the one element, not everything inside it; initial = the steady state)
    let out = `@property --tui-hl { syntax: "<color>"; inherits: false; initial-value: ${fill}; }
@property --tui-hli { syntax: "<image> | none"; inherits: false; initial-value: none; }
/* hover highlights: the selection colour, one for all; --tui-hl / --tui-hli are animated by the dissolve */
${HLS_ALL} { background-color: var(--tui-hl, var(--tui-sel)) !important; background-image: var(--tui-hli, none) !important;
  background-size: ${+(8 * P).toFixed(3)}px ${+(8 * P).toFixed(3)}px !important; background-repeat: repeat !important; background-position: 0 0 !important; }
/* no hover motion: scale / rotate bumps off */
${kill.join(",\n")} { transform: none !important; scale: none !important; rotate: none !important; }
`;
    out += `@keyframes tui-hl-in { ${HL_FRAMES("in", fill)} }\n@keyframes tui-hl-out { ${HL_FRAMES("out", fill)}\n100% { --tui-hl: transparent; --tui-hli: none; } }\n`;
    out += "@media (prefers-reduced-motion: no-preference) {\n";
    out += `${HLS} { animation: tui-hl-in var(--tui-dis) linear backwards !important; }\n`;
    out += `${HLO} { background-color: var(--tui-hl, var(--tui-sel)) !important; background-image: var(--tui-hli, none) !important;
  background-size: ${+(8 * P).toFixed(3)}px ${+(8 * P).toFixed(3)}px !important; background-repeat: repeat !important; animation: tui-hl-out var(--tui-dis) linear forwards !important; }\n`;
    if (yes.length) {
      out += `${yes.filter((c) => !c.nested).map((c) => c.inSel).join(",\n") || "#_"} { animation: tui-dissolve-in var(--tui-dis) linear backwards !important; ${MASK} }\n`;
      for (const c of yes) out += `${c.outSel} { ${c.decl} pointer-events: none !important; ${c.nested ? "" : `animation: tui-dissolve-out var(--tui-dis) linear forwards !important; ${MASK}`} }\n`;
    }
    out += "}\n";
    dis.textContent = out;
    hostSel = [...HL_HOSTS, ...new Set(yes.map((c) => c.host))].filter(okSel).join(",");
    stats.hoverRules = yes.length; stats.kills = kill.length;
  }
  const dis = document.createElement("style");
  dis.id = `${ID}-dis`;
  document.head.appendChild(dis);
  let hostSel = HL_HOSTS.join(",");
  const sheetsSoon = () => { if (!sheetsTimer) sheetsTimer = later("sheets", () => { sheetsTimer = 0; walkSheets(); probeHover(); applyDis(); }, 400); };
  let sheetsTimer = 0;
  const headMo = new MutationObserver(guard("headMo", (ms) => {
    for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && /^(LINK|STYLE)$/.test(n.tagName) && !n.id?.startsWith(ID)) return sheetsSoon();
  }));
  headMo.observe(document.head, { childList: true });
  on(document, "load", (e) => { if (e.target?.tagName === "LINK") sheetsSoon(); }, true);
  // probing is cheap but not free: only after the page changed (flush / navigation), at most every 1.5 s
  const probeSoon = () => { if (probeDirty || performance.now() - probeAt > 1500) { if (!probeTimer) probeTimer = later("probe", () => { probeTimer = 0; probeHover(); }, 300); } };
  let probeTimer = 0;
  later("walk0", () => { walkSheets(); probeHover(); applyDis(); }, 300);
  applyDis();

  // keys and highlights revealed by hover: remember the hosts just left and keep [data-tui-leave] on them while they dissolve out
  let chain = []; // hovered hosts, innermost first
  const leaving = new Map(); // host → timer
  const unleave = (h) => { cancel(leaving.get(h)); leaving.delete(h); h.removeAttribute("data-tui-leave"); };
  const leave = (h) => {
    if (!h.isConnected || reduced.matches) return;
    unleave(h);
    h.setAttribute("data-tui-leave", "");
    leaving.set(h, later("unleave", () => unleave(h), DIS_MS + 20));
  };
  const hoverTo = (h) => {
    if (h === chain[0]) return;
    const next = [];
    for (let x = h; x && next.length < 8; x = x.parentElement?.closest(hostSel)) next.push(x);
    for (const x of chain) if (!next.includes(x)) leave(x);
    for (const x of next) if (leaving.has(x)) unleave(x);
    chain = next;
  };
  on(document, "pointerover", (e) => { if (!dead && e.target instanceof Element) hoverTo(e.target.closest(hostSel)); }, true);
  on(document.documentElement, "pointerleave", () => { if (!dead) hoverTo(null); });

  // ---------- the HUD pane ----------
  const grid = () => document.querySelector("#global-nav-bar")?.parentElement;
  const pane = document.createElement("div");
  pane.id = ID;
  pane.innerHTML = `<div class="grip" title="drag to resize"></div><div class="msg">connecting to <b>audio-hud</b>…</div>`;
  const msg = pane.querySelector(".msg");
  let frame = null, shown = localStorage.getItem(`${ID}:shown`) !== "0";

  // the iframe is the HUD itself (its own origin, worker and SSE); it only exists while the pane is shown,
  // so hiding it stops the capture and the DSP. Reachability first, so a dead server gets a hint, not an error page.
  let probing = false;
  async function connect() {
    if (!shown || frame || probing) return;
    probing = true;
    try {
      // bounded: a probe that never settles would leave `probing` set and the pane stuck on "connecting…" for good
      await fetch(new URL("/theme", HUD_URL), { mode: "no-cors", cache: "no-store", signal: AbortSignal.timeout(3000) });
      if (shown && !frame) {
        frame = document.createElement("iframe");
        frame.src = HUD_URL;
        frame.allow = "autoplay";
        pane.appendChild(frame);
        msg.hidden = true;
      }
    } catch {
      msg.hidden = false;
      msg.innerHTML = `<b>audio-hud</b> is not running on ${new URL(HUD_URL).host}\nstart it with  <b>audio-hud serve</b>  (retrying)`;
    } finally { probing = false; }
  }
  function show(v) {
    const changed = v !== shown;
    shown = v;
    localStorage.setItem(`${ID}:shown`, v ? "1" : "0");
    if (button) button.active = v;
    if (v) {
      pane.classList.remove("collapsed");
      if (changed) dissolve(pane, "in");
      void connect();
    } else if (changed) {
      // dissolve out first; the collapse (and the iframe, which stops the capture) waits for it
      dissolve(pane, "out", { after: () => { if (shown) return; pane.classList.add("collapsed"); if (frame) { frame.remove(); frame = null; } } });
    }
  }
  pane.classList.toggle("collapsed", !shown);

  // drag the top border to resize
  const grip = pane.querySelector(".grip");
  on(grip, "pointerdown", (e) => {
    grip.setPointerCapture(e.pointerId);
    const y0 = e.clientY, h0 = pane.getBoundingClientRect().height;
    if (frame) frame.style.pointerEvents = "none";
    const move = (ev) => {
      const h = Math.max(90, Math.min(innerHeight * 0.6, h0 - (ev.clientY - y0)));
      document.documentElement.style.setProperty("--tui-hud-h", `${Math.round(h)}px`);
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      if (frame) frame.style.pointerEvents = "";
      localStorage.setItem(`${ID}:h`, String(Math.round(pane.getBoundingClientRect().height)));
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up, { once: true });
  });

  // ---------- toggle: a player-bar button and Ctrl+Alt+H ----------
  const ICON = `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M1 13h2V7H1zm3 0h2V3H4zm3 0h2V9H7zm3 0h2V5h-2zm3 0h2v-3h-2z"/></svg>`;
  let button = null;
  try {
    button = new Spicetify.Playbar.Button("audio-hud", ICON, () => show(!shown), false, shown);
    button.register();
  } catch { /* old Spicetify: the key still works */ }
  on(document, "keydown", (e) => {
    if (e.ctrlKey && e.altKey && !e.shiftKey && e.key.toLowerCase() === "h") { e.preventDefault(); show(!shown); }
  }, true);

  // ---------- pane frames: [n] title in the top border, status in the bottom one ----------
  const mmss = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const mainTitle = () => {
    const p = Spicetify.Platform.History?.location?.pathname ?? "/";
    const t = p === "/" ? "home" : p.split("/").filter(Boolean)[0] ?? "home";
    if (!["playlist", "album", "artist", "show", "episode"].includes(t)) return t;
    const name = (document.querySelector('#main-view [data-testid="entityTitle"], #main-view [data-testid="adaptiveEntityTitle"], #main-view h1')?.textContent ?? "").trim().toLowerCase();
    return name ? `${t} <b>${escapeHtml(name)}</b>` : t;
  };
  const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const mainScroll = () => document.querySelector("#main-view [data-overlayscrollbars-viewport]") ?? document.querySelector(".main-view-container__scroll-node");
  const PANES = [
    { el: () => document.querySelector("#Desktop_LeftSidebar_Id"), n: 1, title: () => "lib",
      foot: () => { const g = document.querySelector('#Desktop_LeftSidebar_Id [role="grid"][aria-rowcount]'); return g ? `${g.getAttribute("aria-rowcount")}` : ""; } },
    { el: () => document.querySelector("#main-view"), n: 2, title: mainTitle,
      foot: () => {
        const g = document.querySelector('#main-view [role="grid"][aria-rowcount]');
        const rows = g ? Math.max(0, Number(g.getAttribute("aria-rowcount")) - 1) : 0;
        const s = mainScroll(), max = s ? s.scrollHeight - s.clientHeight : 0;
        const pos = !s || max <= 4 ? "all" : s.scrollTop <= 2 ? "top" : s.scrollTop >= max - 2 ? "bot" : `${Math.round((s.scrollTop / max) * 100)}%`;
        return `${rows ? `${rows} ${/^\/(album|playlist|collection)/.test(Spicetify.Platform.History?.location?.pathname ?? "") ? "tracks" : "rows"} · ` : ""}${pos}`;
      } },
    { el: () => document.querySelector(".Root__right-sidebar-peek")?.parentElement, n: 3,
      title: () => (document.querySelector('aside[aria-label]:not([aria-label="Now playing bar"])')?.getAttribute("aria-label") ?? "now playing").replace(/ view$/i, "").toLowerCase(),
      foot: () => { const d = Spicetify.Player.getDuration(); return d > 0 ? `${mmss(Spicetify.Player.getProgress())}/${mmss(d)}` : ""; } },
    { el: () => pane, n: 4, top: true, title: () => "audio-hud", foot: () => "drag ═ resize · ^⌥H hide" },
    { el: () => document.querySelector('[data-testid="now-playing-bar"]')?.closest(".Root > div > div") ?? document.querySelector('[data-testid="now-playing-bar"]')?.parentElement, n: 5, top: true, title: () => "player",
      foot: () => {
        const rep = ["off", "ctx", "one"][Spicetify.Player.getRepeat()] ?? "off";
        return `vol ${Math.round((Spicetify.Player.getVolume() ?? 0) * 100)} · shuf ${Spicetify.Player.getShuffle() ? "on" : "off"} · rep ${rep}`;
      } },
  ];
  const frames = new Map(); // pane def → {host, frame, t, f, tv, fv}
  function frameAll() {
    for (const d of PANES) {
      const host = d.el();
      if (!host) continue;
      let fr = frames.get(d);
      if (!fr || fr.host !== host || !fr.frame.isConnected) {
        fr?.frame.remove();
        const frame = document.createElement("div");
        frame.className = d.top ? "tui-frame top-status" : "tui-frame";
        frame.innerHTML = `<span class="t"></span><span class="f"></span>`;
        host.dataset.tuiPane = String(d.n);
        host.appendChild(frame);
        fr = { host, frame, t: frame.children[0], f: frame.children[1], tv: "", fv: "" };
        frames.set(d, fr);
      }
      // Spicetify.Player.* throws until the player state has loaded (just after Spotify starts): one pane's
      // text failing must not take down the rest (an uncaught throw here once killed the init before the HUD connected)
      const safe = (f) => { try { return f() ?? ""; } catch { return ""; } };
      const tv = `[${d.n}] ${safe(d.title)}`, fv = safe(d.foot);
      if (tv !== fr.tv) { fr.tv = tv; fr.t.innerHTML = tv; }
      if (fv !== fr.fv) { fr.fv = fv; fr.f.textContent = fv; }
    }
  }
  let footRaf = 0;
  const footSoon = () => { if (!footRaf) footRaf = nextFrame("footer", () => { footRaf = 0; frameAll(); topBar(); }); };
  // the sticky header: Spotify fades its background in over the first ~100 px of scroll, but only shows the title
  // and play key in it much later (~330 px). In between it's a solid, empty band over the page, which reads as a
  // glitch once the page under it is dithered. So the band follows its content: there exactly when the title is
  // (instantly, no fade); pages without that content keep Spotify's own fade, snapped to on/off.
  const BAR_SHADE = [0, 0, 0, 0.6]; // Spotify's .main-topBar-overlay, folded into the band's colour
  let barKey = "", barEl = null, barContent = null, barShowing = null;
  // Spotify flips these in its own frames: follow the attributes. Never synchronously (our own writes could re-trigger
  // it): one frame later, one run per frame, and topBar() itself writes nothing unless something changed.
  let barRaf = 0;
  const barSoon = () => { if (!barRaf) barRaf = nextFrame("barSoon", () => { barRaf = 0; topBar(); }); };
  const barMo = new MutationObserver(guard("barMo", barSoon));
  // the page's colour as Spotify shows it, or null: the entity header's fill (set there on every entity page; on the
  // top bar only sometimes), on Home the top band's inline colour (it follows the hovered shortcut); our dither
  // overrides their computed colours, so the inline value comes first
  // The element it comes from is remembered (Home's band or the entity header's fill), so a recolour reads one inline
  // value instead of rescanning and measuring; the scan only runs again when that element is gone, at most every 2 s.
  let tintEl = null, tintMissAt = -1e9;
  const fill = (e) => { const c = rgba(e.style.backgroundColor || curBg.get(e) || getComputedStyle(e).backgroundColor); return c[3] > 0.9 ? c : null; };
  function pageTint(bar) {
    const mv = document.querySelector("#main-view");
    if (!mv) return null;
    const head = mv.querySelector('[data-testid="entity-header"] > div');
    let c = null;
    if (head) { tintEl = head; c = fill(head); }
    else if (tintEl?.isConnected && mv.contains(tintEl)) c = fill(tintEl);
    else if (performance.now() - tintMissAt > 2000) {
      stats.tintScans++;
      tintEl = null;
      for (const e of mv.querySelectorAll('main [style*="background-color"]')) {
        const r = e.getBoundingClientRect();
        if (r.height > 100 && r.width > 300 && (c = fill(e))) { tintEl = e; break; }
      }
      if (!tintEl) tintMissAt = performance.now();
    }
    if (c) return c;
    const hex = bar && getComputedStyle(bar).getPropertyValue("--background-base").trim().match(/^#([0-9a-f]{6})/i)?.[1];
    return hex ? [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(1) : null;
  }
  // whether Spotify is showing the title: it adds a class to the content when it does (its own hashed one, so match
  // "any class that is not a stable main-* one and not ours"). Never our computed styles: the dissolve keeps the title
  // visible while it goes out, which would read as "showing" again.
  const spotifyShows = (content) => [...content.classList].some((c) => !c.startsWith("tui-") && !c.startsWith("main-"));
  const mvSet = (mv, k, v) => { // write only when it changes: a no-op write is still a mutation for whoever observes mv
    if (v == null) { if (mv.style.getPropertyValue(k)) mv.style.removeProperty(k); }
    else if (mv.style.getPropertyValue(k) !== v) mv.style.setProperty(k, v);
  };
  function topBar() {
    stats.bar++;
    const el = document.querySelector("#main-view .main-topBar-background");
    const tint = pageTint(el), mv = document.querySelector("#main-view");
    const col = tint && cssColor(over(BAR_SHADE, tint));
    // (a :has() in the stylesheet would re-evaluate on every DOM change under the page; this attribute is the same test)
    if (mv) mv.toggleAttribute("data-tui-photo", !!mv.querySelector('[data-testid="background-image"]'));
    if (mv) { mvSet(mv, "--tui-page", tint && cssColor(tint)); mvSet(mv, "--tui-page-dark", col); }
    if (!el) return;
    const content = document.querySelector('#main-view [data-testid="topbar-content"]');
    if (el !== barEl || content !== barContent) {
      barMo.disconnect();
      barMo.observe(el, { attributes: true, attributeFilter: ["style"] });
      if (content) barMo.observe(content, { attributes: true, attributeFilter: ["class"] });
      barEl = el; barContent = content; barKey = ""; barShowing = null; // a new page's bar just is, it doesn't dissolve
    }
    const showing = content ? spotifyShows(content) : Number(el.style.opacity || 0) >= 0.5;
    const barCol = col ?? cssColor(over(BAR_SHADE, rgba(getComputedStyle(mv).backgroundColor)));
    const key = `${barCol}|${showing}`;
    if (key === barKey) return;
    if (runaway("barFlip", 40)) return; // the bar changing state 40 times a second is a loop, whatever causes it
    barKey = key;
    if (el.style.getPropertyValue("--tui-bar-c") !== barCol) el.style.setProperty("--tui-bar-c", barCol);
    if (barShowing !== null && showing !== barShowing) { // the band and its title appear / vanish together: dissolve both
      if (showing) { el.classList.remove("tui-leaving"); dissolve(el, "in"); dissolve(content, "in"); }
      else { dissolve(el, "out", { extra: ["tui-leaving"] }); dissolve(content, "out"); }
    }
    barShowing = showing;
    el.classList.toggle("tui-solid", showing);
  }
  on(document, "scroll", footSoon, { capture: true, passive: true });

  // ---------- keep it docked (React may rebuild the root) ----------
  const dock = () => { const g = grid(); if (g && pane.parentElement !== g) g.appendChild(pane); if (g?.parentElement?.classList.contains("Root")) tag(g, "data-tui-grid", true); };
  dock();
  tagStructure();
  frameAll();
  if (shown) void connect();
  void pollTheme();
  // mirror play state and volume onto the bar, for the glyph before the title and the number by the volume meter
  const syncBar = () => {
    const bar = document.querySelector(NOW);
    if (!bar) return;
    const pp = bar.querySelector('[data-testid="control-button-playpause"]')?.getAttribute("aria-label") ?? "";
    const playing = /^pause/i.test(pp) ? "1" : "0";
    if (pp && bar.dataset.tuiPlay !== playing) bar.dataset.tuiPlay = playing;
    const vb = bar.querySelector('[data-testid="volume-bar"]');
    let vol; try { vol = String(Math.round((Spicetify.Player.getVolume() ?? 0) * 100)); } catch { return; }
    if (vb && vb.dataset.tuiVol !== vol) vb.dataset.tuiVol = vol;
  };
  const syncSoon = () => later("sync", syncBar, 50);
  const PEV = ["onplaypause", "onvolume", "songchange"];
  for (const ev of PEV) { try { Spicetify.Player.addEventListener(ev, syncSoon); } catch { /* gone */ } }
  const tick = setInterval(guard("tick", () => { dock(); tagStructure(); frameAll(); syncBar(); entityRamp(); topBar(); if (shown && !frame) void connect(); }, 20), 1000);
  const themeTick = setInterval(guard("theme", () => { void pollTheme(); applyDis(); }, 20), 3000); // (applyDis: huewire may have changed the selection colour)
  const unlisten = Spicetify.Platform.History?.listen?.(guard("history", () => { for (const c of cands.values()) if (c.state === "no") c.state = ""; probeDirty = true; later("h-probe", probeSoon, 900); tintEl = null; tintMissAt = -1e9; later("h-frames", frameAll, 400); later("h-scan", () => { seen = new WeakSet(); queueScan(rootEl); }, 600); later("h-bar", () => { entityRamp(); topBar(); }, 700); }));

  disposeFn = function dispose() {
      if (disposed) return;
      disposed = dead = true;
      clearInterval(tick); clearInterval(themeTick);
      for (const t of [...timers]) clearTimeout(t);
      timers.clear();
      for (const r of frames_) cancelAnimationFrame(r);
      frames_.clear();
      mo.disconnect(); barMo.disconnect(); styleMo.disconnect(); headMo.disconnect();
      unlisten?.();
      for (const ev of PEV) { try { Spicetify.Player.removeEventListener(ev, syncSoon); } catch { /* gone */ } }
      document.querySelector(NOW)?.removeAttribute("data-tui-play");
      document.querySelector('[data-testid="volume-bar"]')?.removeAttribute("data-tui-vol");
      off.forEach((f) => f());
      for (const el of [...live.keys()]) endDissolve(el);
      for (const h of [...leaving.keys()]) unleave(h);
      barEl?.classList.remove("tui-solid", "tui-leaving", "tui-in", "tui-out");
      barEl?.style.removeProperty("--tui-bar-c");
      barContent?.classList.remove("tui-in", "tui-out");
      pane.classList.remove("tui-in", "tui-out");
      for (const e of document.querySelectorAll("[data-tui-leave]")) e.removeAttribute("data-tui-leave");
      try { button?.deregister(); } catch { /* gone */ }
      for (const fr of frames.values()) { fr.frame.remove(); delete fr.host.dataset.tuiPane; }
      for (const el of [...touched]) unput(el);
      for (const e of tagged) for (const a of ["data-tui-grid", "data-tui-thead", "data-tui-sub"]) e.removeAttribute(a);
      tagged.clear();
      pane.remove();
      style.remove(); dis.remove();
      for (const k of ["--tui-page", "--tui-page-dark"]) document.querySelector("#main-view")?.style.removeProperty(k);
      document.querySelector("#main-view")?.removeAttribute("data-tui-photo");
      for (const k of ["--tui-hud-h", "--tui-red", "--tui-green", "--tui-yellow", "--tui-blue", "--tui-magenta", "--tui-cyan"]) document.documentElement.style.removeProperty(k);
  };
  window.__tuiHud = { show, stats, dispose: () => disposeFn() };
})();
