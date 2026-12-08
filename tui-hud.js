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
    // (the like key also gets a lottie layer, a div in the icon wrapper, while it animates: it would play beside our glyph)
    return `${sels.map((s) => `${s} svg, ${s} [class*="button__icon-wrapper"] > div`).join(",")} { display: none !important; }\n` +
      (/>\s*span$/.test(sel) ? "" : `${sels.join(",")} { column-gap: 0 !important; }\n`) +
      `${sels.map((s) => `${s}::before`).join(",")} { content: "\\${cp.toString(16)}" !important; position: static !important;
        display: inline-block !important; font: 400 ${px}px/1 var(--tui-icon) !important; width: auto !important; height: auto !important;
        border: 0 !important; background: none !important; inset: auto !important; border-radius: 0 !important;
        transform: none !important; translate: ${glyphShift(cp, px)}; ${extra} }`; // (transform: Spotify's "on" dot under shuffle / repeat is this ::before, centred by translate(-50%))
  }).join("\n");

  // ---------- dissolve: what appears or vanishes goes through the dither, 16 Bayer steps, not a fade ----------
  const DIS_MS = 180;
  const FRAMES = (levels) => levels.map((k, i) => `${+(i * 100 / levels.length).toFixed(3)}% { -webkit-mask-image: ${k >= 16 ? "none" : dither(k / 16)}; mask-image: ${k >= 16 ? "none" : dither(k / 16)}; animation-timing-function: steps(1, end); }`).join("\n");
  const RANGE = (a, b) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => a + Math.sign(b - a) * i);
  // popups dissolve in by CSS alone: an animation runs when the element is inserted (or shown), never on a re-render
  const POPUPS = '#context-menu, [role="menu"], .main-contextMenu-menu, [role="tooltip"], #search-dropdown, [role="dialog"]';
  const dissolveCss = `
:root { --tui-dis: ${DIS_MS}ms; }
/* Spotify's own slides (View Transitions: the expanded now-playing view, the full library) are switched off: what
   appears or vanishes dissolves instead (frameAll dissolves the view and what it uncovers) */
::view-transition-group(*), ::view-transition-image-pair(*), ::view-transition-old(*), ::view-transition-new(*) { animation: none !important; }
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
  --tui-hud-w: ${Number(localStorage.getItem(`${ID}:w`)) || 420}px;
  --tui-player-w: ${Number(localStorage.getItem(`${ID}:pw`)) || 380}px;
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
#${ID}[data-tui-fill] { height: auto; align-self: stretch; }
#${ID}.collapsed, #${ID}.offline { display: none; }
#${ID} iframe { flex: 1; width: 100%; height: 100%; border: 0; background: var(--tui-bg); margin: 2px 4px; }
#${ID} .msg { margin: auto; color: var(--tui-dim); font: 12px var(--tui-font); white-space: pre; }
#${ID} .msg b { color: var(--tui-hot); font-weight: 600; }
/* a pane standing in a column (side by side with others): the HUD takes a width instead of a height */
#${ID}[data-tui-orient="col"] { height: auto; width: var(--tui-hud-w); }
/* ---- each pane, turned: what a pane looks like when it stands the other way round ---- */
/* [5] player as a column: progress is a meter down the left side (filling top to bottom), volume a fader up the
   right (filling bottom to top); between them the cover (big, sharp), the title, the transport keys and the other keys */
[data-tui-pane="5"][data-tui-orient="col"] { width: var(--tui-player-w); }
[data-tui-pane="5"][data-tui-orient="col"] > .tui-frame { inset: 12px 8px 4px; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} { position: absolute !important; inset: 14px 9px 5px !important; top: 14px !important;
  width: auto !important; height: auto !important; min-width: 0 !important; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div { flex-direction: column !important; align-items: center !important; justify-content: center !important;
  gap: 22px; height: 100% !important; padding: 16px 64px !important; box-sizing: border-box; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div > div { width: 100% !important; max-width: none !important; min-width: 0 !important; justify-content: center !important; flex: none !important; }
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="now-playing-widget-v2"] { flex-direction: column !important; align-items: center !important; gap: 10px; text-align: center; width: 100% !important; }
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="now-playing-widget-v2"] > :not([data-testid="cover-art-container"]) { justify-content: center; max-width: 100%; }
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="now-playing-widget-v2"] :is(span, a) { white-space: normal !important; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} [data-testid="cover-art-container"] { width: min(100%, 240px) !important; height: auto !important; aspect-ratio: 1; margin: 0 !important; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} [data-testid="cover-art-container"] :is(div, button, img) { width: 100% !important; height: 100% !important; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} [data-testid="cover-art-container"] img { content: var(--tui-cover); }
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="player-controls"] > :nth-child(2) { display: none !important; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div > div:last-child, [data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div > div:last-child > div { flex-wrap: wrap !important; justify-content: center !important; row-gap: 8px; }
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="volume-bar"] > div:not(:first-child), [data-tui-pane="5"][data-tui-orient="col"] [data-testid="volume-bar"]::after { display: none !important; }
.tui-vm { display: none; position: absolute; top: 24px; bottom: 14px; width: 8ch; z-index: 3; flex-direction: column; align-items: center; gap: 6px;
  font: var(--tui-fs)/1 var(--tui-font); color: var(--tui-dim); white-space: nowrap; }
[data-tui-orient="col"] > .tui-vm { display: flex; }
.tui-vm.prog { left: 14px; } .tui-vm.vol { right: 14px; }
.tui-vm .a { color: var(--tui-fg); }
.tui-vm .m { flex: 1; width: 12px; box-sizing: border-box; border: 1px solid var(--tui-line); position: relative; cursor: pointer; touch-action: none; }
.tui-vm .m::before, .tui-vm .m i { content: ""; position: absolute; left: 1px; right: 1px;
  -webkit-mask: linear-gradient(#000 0 5px, transparent 5px) 0 0 / 100% 7px repeat-y; mask: linear-gradient(#000 0 5px, transparent 5px) 0 0 / 100% 7px repeat-y; }
.tui-vm .m::before { top: 2px; bottom: 2px; background: color-mix(in srgb, var(--tui-dim) 35%, transparent); }
.tui-vm .m i { background: var(--tui-hot); height: calc((100% - 4px) * var(--f, 0)); }
.tui-vm.prog .m i { top: 2px; }
/* the fader fills from the bottom: its cells are counted from the bottom edge too, so fill and track line up */
.tui-vm.vol .m i { bottom: 2px; }
.tui-vm.vol .m::before, .tui-vm.vol .m i { -webkit-mask-position: 0 100%; mask-position: 0 100%; }
.tui-vm .m:hover { border-color: var(--tui-hot); }
/* [3] the now-playing view as a row (a wide, short strip): its sections flow into columns, read left to right */
[data-tui-pane="3"][data-tui-orient="row"] aside[aria-label="Now playing view"] [data-overlayscrollbars-viewport] { overflow-x: auto !important; overflow-y: hidden !important; }
[data-tui-pane="3"][data-tui-orient="row"] aside[aria-label="Now playing view"] [data-overlayscrollbars-viewport] > div { display: block !important; height: 100% !important;
  columns: 340px; column-gap: 24px; column-fill: auto; box-sizing: border-box; }
[data-tui-pane="3"][data-tui-orient="row"] aside[aria-label="Now playing view"] [data-overlayscrollbars-viewport] > div > :nth-child(2) { display: contents !important; }
[data-tui-pane="3"][data-tui-orient="row"] aside[aria-label="Now playing view"] [data-overlayscrollbars-viewport] > div > :first-child { max-height: 100%; aspect-ratio: 1; width: auto !important; max-width: 100%; overflow: hidden; }
[data-tui-pane="3"][data-tui-orient="row"] aside[aria-label="Now playing view"] [data-overlayscrollbars-viewport] > div > :nth-child(2) > * { break-inside: avoid; margin-bottom: 16px; }
[data-tui-pane="3"][data-tui-orient="row"] aside[aria-label="Now playing view"] .os-scrollbar-vertical { display: none !important; }
/* [1] library as a row: the shelf runs sideways, its covers as tall as the strip. The list is virtualized on its
   vertical scroll, so it is not re-flowed: its scroller is turned a quarter and scaled by k = strip height / one row
   (JS sets --tui-shelf-k), each cover turned back. Spotify still scrolls it vertically and renders the right rows
   (its layout length is the strip's width / k), and the wheel moves it along the strip.
   (Only the collapsed, covers-only library: the full list reads fine as a list in a wide strip.) */
#Desktop_LeftSidebar_Id[data-tui-orient="row"] { width: auto !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"] .YourLibraryX { flex-direction: row !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"] .YourLibraryX > :first-child { flex: none !important; width: 72px; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"] .YourLibraryX > :nth-child(2) { flex: 1 1 0 !important; min-width: 0; height: auto !important; position: relative; container-type: size; overflow: hidden; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"] .YourLibraryX > :nth-child(2) > [data-overlayscrollbars-viewport] {
  position: absolute !important; left: 0 !important; top: 0 !important; max-height: none !important;
  width: calc(100cqh / var(--tui-shelf-k, 1)) !important; height: calc(100cqw / var(--tui-shelf-k, 1)) !important;
  transform: translateY(100cqh) rotate(-90deg) scale(var(--tui-shelf-k, 1)); transform-origin: 0 0; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"] .YourLibraryX > :nth-child(2) > .os-scrollbar { display: none !important; }
/* collapsed: each cover turned back upright, grown from 48 to 60 of its 64px slot (narrower gaps) */
#Desktop_LeftSidebar_Id[data-tui-orient="row"][data-tui-mini] [role="row"] [class*="__header-side"] > [class*="__header-side"] { rotate: 90deg; scale: 1.25; }
/* expanded: the header (title, filters, search / sort) is a column on the left; each row a card (cover over its name),
   upright, 64 units wide and as long as the turned row (R = strip height / k); text sized in units of 1/k so it reads 12px */
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :first-child { width: 352px; overflow: hidden; padding: 6px 10px 4px 12px; box-sizing: border-box;
  display: flex; flex-direction: column; justify-content: center; gap: 6px; }
/* header column: one tight title row (title, then + and expand as small keycaps), the filter chips wrapping onto lines */
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :first-child > header { padding: 0 !important; margin: 0 !important; width: 100% !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :first-child > header > div { width: 100% !important; justify-content: space-between !important; padding: 0 !important; min-height: 0 !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :first-child :is(button[aria-label="Create"], button[aria-label="Expand Your Library"]) {
  width: 24px !important; height: 24px !important; min-width: 0 !important; min-block-size: 0 !important; padding: 0 !important; border: 1px solid var(--tui-line) !important; background: var(--tui-bg) !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :first-child :is(button[aria-label="Create"], button[aria-label="Expand Your Library"]):hover { background: var(--tui-sel) !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :first-child button[aria-label="Create"] > span { display: none !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :first-child > header :is(div, button) { margin-inline: 0 !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :first-child button[aria-label="Collapse Your Library"] { transform: none !important; gap: 1ch; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :first-child > header ~ div { width: 100% !important; padding: 0 !important; margin: 0 !important; height: auto !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :first-child > header ~ div :is(div, [role="presentation"]):has(> [aria-label="Filter options"]),
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :first-child > header ~ div > div { overflow: visible !important; width: 100% !important; height: auto !important; mask: none !important; -webkit-mask: none !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [aria-label="Filter options"] { flex-wrap: wrap !important; row-gap: 2px; column-gap: 0; width: 100% !important; transform: none !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [aria-label="Filter options"] [data-encore-id="chip"] > span { padding-inline: 3px !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [aria-label="Filter options"] [data-encore-id="chip"] { margin: 0 !important; }
/* the header's last line: filter field and sort key (ours, wired to Spotify's own: see libBar) */
.tui-libbar { display: none; width: 100%; gap: 6px; align-items: center; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .tui-libbar { display: flex; }
.tui-libbar label { flex: 1; min-width: 0; display: flex; align-items: center; gap: 1ch; height: 24px; box-sizing: border-box; padding: 0 6px;
  border: 1px solid var(--tui-line); background: var(--tui-bg); color: var(--tui-dim); font: var(--tui-fs)/1 var(--tui-font); cursor: text; }
.tui-libbar label:focus-within { border-color: var(--tui-hot); color: var(--tui-hot); }
.tui-libbar label b { font: 400 14px/1 var(--tui-icon); font-weight: 400; }
.tui-libbar input { flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0; background: none; color: var(--tui-fg); font: var(--tui-fs)/1 var(--tui-font) !important; }
.tui-libbar input::placeholder { color: var(--tui-dim); }
.tui-libbar button { flex: none; height: 24px; box-sizing: border-box; padding: 0 8px; display: inline-flex; align-items: center; gap: 1ch;
  border: 1px solid var(--tui-line); background: var(--tui-bg); color: var(--tui-fg); font: var(--tui-fs)/1 var(--tui-font) !important; cursor: pointer; white-space: nowrap; }
.tui-libbar button b { color: var(--tui-dim); font-weight: 400; }
.tui-libbar button:hover { background: var(--tui-sel); }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [aria-label="Filter options"] > *, #Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [aria-label="Filter options"] > * > * { height: 22px !important; }
/* a card's own small icons (now playing, pinned, downloaded) at their size on screen, not grown with the shelf */
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"] [class*="list-row__header"]:not([class*="header-side"]) svg {
  width: calc(12 * var(--u)) !important; height: calc(12 * var(--u)) !important; flex: none; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :first-child > header ~ div > div > div:not([role]):not(:has([aria-label="Filter options"])) { display: none !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"] > div { position: relative; height: 64px; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :nth-child(2) > [data-overlayscrollbars-viewport] {
  --R: calc(100cqh / var(--tui-shelf-k, 1)); --u: calc(1px / var(--tui-shelf-k, 1)); }
/* a card is centred on its own row (the list pads its rows), so it sits mid-strip whatever the padding */
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"] > div > div {
  position: absolute !important; width: 58px !important; height: calc(var(--R) - 8 * var(--u)) !important; left: calc(50% - 29px) !important; top: calc(32px - (var(--R) - 8 * var(--u)) / 2) !important;
  rotate: 90deg; display: grid !important; grid-template: auto auto / 100% !important; justify-items: center; align-content: center; gap: calc(3 * var(--u));
  padding: 0 2px !important; box-sizing: border-box; overflow: hidden !important; }
/* Spotify's own search / sort row (the scroller's first child, before the list) is folded away: the header's bar
   (.tui-libbar) stands in for it. Kept in place at no size, so the sort menu still has something to open from. */
#Desktop_LeftSidebar_Id[data-tui-orient="row"] button[aria-label="Expand Your Library"] { display: none !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) .YourLibraryX > :nth-child(2) > [data-overlayscrollbars-viewport] > div > :first-child:not(:has([role="grid"])) {
  height: 0 !important; min-height: 0 !important; padding: 0 !important; margin: 0 !important; overflow: hidden !important; visibility: hidden; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"] [class*="list-row__header-side"]:not([class*="flex"]) {
  width: min(56px, calc(var(--R) - 46 * var(--u))) !important; height: min(56px, calc(var(--R) - 46 * var(--u))) !important; margin: 0 !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"] [class*="list-row__header-side"] :is(div, img) { width: 100% !important; height: 100% !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"] [class*="list-row__header"]:not([class*="header-side"]) { width: 100% !important; min-width: 0; justify-content: center; text-align: center; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"] [class*="list-row__column"] { width: 100% !important; min-width: 0; align-items: center; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"] [class*="list-row__column"] > * { display: block !important; max-width: 100%; min-width: 0;
  white-space: nowrap !important; overflow: hidden; text-overflow: ellipsis; text-align: center; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"] :is(p, span, a) {
  font-size: calc(12 * var(--u)) !important; line-height: 1.3 !important; max-width: 100%; white-space: nowrap !important; overflow: hidden; text-overflow: ellipsis; }

/* ---- layout: pane titles are handles; dragging one shows where it lands ---- */
.tui-frame .t { pointer-events: auto; cursor: grab; }
html.tui-dragging, html.tui-dragging * { cursor: grabbing !important; user-select: none !important; }
.tui-drop { position: fixed; z-index: 10000; pointer-events: none; box-sizing: border-box; border: 2px solid var(--tui-hot);
  background: color-mix(in srgb, var(--tui-hot) 14%, transparent); display: flex; align-items: center; justify-content: center; }
.tui-drop span { font: 700 12px/1 var(--tui-font); color: var(--tui-bg); background: var(--tui-hot); padding: 3px 1ch; white-space: pre; }
.tui-drop[hidden] { display: none; }
/* resize handles: the gaps between panes; a line lights up under the pointer */
.tui-handles { position: fixed; inset: 0; pointer-events: none; z-index: 3; }
.tui-handle { position: absolute; pointer-events: auto; touch-action: none; }
.tui-handle.x { cursor: col-resize; } .tui-handle.y { cursor: row-resize; }
.tui-handle::after { content: ""; position: absolute; background: var(--tui-hot); opacity: 0; }
.tui-handle.x::after { top: 0; bottom: 0; left: calc(50% - 1px); width: 2px; }
.tui-handle.y::after { left: 0; right: 0; top: calc(50% - 1px); height: 2px; }
.tui-handle:hover::after, .tui-handle.on::after { opacity: 1; }
/* a sidebar laid out as a row (above / below others) fills its width instead of keeping its own panel width */
[data-tui-pane="3"][data-tui-orient="row"] :is(.Root__right-sidebar-peek, .Root__right-sidebar-overlayWrapper, .Root__right-sidebar-peekContent, .Root__right-sidebar-peekContent > div) { width: 100% !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"] > :not(.tui-frame):not(.LayoutResizer__resize-bar) { width: 100% !important; }
[data-tui-pane].tui-lifted > .tui-frame { border-color: var(--tui-hot); border-style: dashed; }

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
/* the right-hand keys keep the same 8px off the frame as the cover does on the left (the last key's 2px margin + 6px) */
${NOW} > div { padding-right: 6px !important; }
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
${NOW} [data-testid="progress-bar-background"] { left: 2px !important; right: 2px !important; top: 2px !important; width: auto !important; transform: none !important; } /* Spotify centres it with translateY(-50%), which lifts it onto the top cap */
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
  const rgba = (c) => { if (Array.isArray(c)) return c.length > 3 ? c : [...c, 1]; // (curBg holds strings and, for a header fill, [r,g,b,a])
    const p = (c.match(/rgba?\(([^)]*)\)/)?.[1] ?? "").split(/[\s,/]+/).filter(Boolean).map(Number); return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, p.length > 3 ? p[3] : 1]; };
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
    if (g) for (const e of g.children) if (!e.dataset.tuiArea) { e.dataset.tuiArea = getComputedStyle(e).gridArea; tagged.add(e); }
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
  // elements only: a Text node swap (our own pane footers, every second and every scrolled frame) is not news
  const queueScan = (n) => { if (n.nodeType !== 1) return; pending.add(n); if (!scanTimer) scanTimer = later("scan", flush, 250); };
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
  // tui-dissolve-out plays. A target counts only if a probe finds it really hidden at rest. Hover scale / rotate bumps
  // are removed: no motion but dissolves.
  // Hover HIGHLIGHTS (rows, cards, list items, menu items, library items, Home's shortcut tiles): one colour, the
  // selection colour, switched at once. A dithered dissolve here was measured as the theme's main hover cost (a keyframe
  // animation on a background restyles and repaints on the main thread every frame; a sweep down a list keeps 2-3 rows
  // animating): style 1.6 s vs 0.3 s and 9-16 vs 2 frames over 33 ms per 3 s sweep (design/perf-handoff.md).
  const HL_HOSTS = [
    '[data-testid="tracklist-row"]', ".main-trackList-trackListRow", '[data-encore-id="card"]', ".main-card-card",
    '[data-encore-id="listRow"]', '[role="menuitem"]', '#global-nav-bar #search-dropdown [role="option"]',
    '#Desktop_LeftSidebar_Id [role="row"][aria-setsize]', ".view-homeShortcutsGrid-shortcut",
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
      if (c.state === "yes" || c.state === "no") continue; // decided; a navigation resets "no" to "" (history listener)
      let els; try { els = document.querySelectorAll(c.target); } catch { c.state = "no"; continue; }
      if (!els.length) { c.state = ""; continue; }
      let hid = false, n = 0;
      for (const el of els) { if (hiddenNow(el, c.kinds)) { hid = true; break; } if (++n >= 8) break; }
      c.state = hid ? "yes" : "no";
      if (hid) { changed = true; for (const el of els) if (hiddenNow(el, c.kinds)) { c.el0 = el; break; } }
    }
    if (changed) applyDis();
  }
  let disKey = "";
  function applyDis() {
    const yes = [...cands.values()].filter((c) => c.state === "yes");
    // a target inside another target of the same host (play container → its button) is masked with the outer one only
    for (const c of yes) c.nested = yes.some((o) => o !== c && o.host === c.host && o.el0 && c.el0 && o.el0 !== c.el0 && o.el0.contains(c.el0));
    const key = `${yes.map((c) => c.inSel + (c.nested ? "n" : "")).join("\n")}|${kills.size}`;
    if (key === disKey) return;
    disKey = key;
    const HLS = HL_HOSTS.map((h) => `${h}:hover`).join(",\n");
    const MASK = "-webkit-mask-size: 100% 100%; mask-size: 100% 100%; -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;";
    const kill = [...kills, BUMP_KILL].filter(okSel);
    let out = `/* hover highlights: the selection colour, one for all, switched at once (see HL_HOSTS) */
${HLS} { background-color: var(--tui-sel) !important; background-image: none !important; }
/* no hover motion: scale / rotate bumps off */
${kill.join(",\n")} { transform: none !important; scale: none !important; rotate: none !important; }
`;
    out += "@media (prefers-reduced-motion: no-preference) {\n";
    if (yes.length) {
      out += `${yes.filter((c) => !c.nested).map((c) => c.inSel).join(",\n") || "#_"} { animation: tui-dissolve-in var(--tui-dis) linear backwards !important; ${MASK} }\n`;
      for (const c of yes) out += `${c.outSel} { ${c.decl} pointer-events: none !important; ${c.nested ? "" : `animation: tui-dissolve-out var(--tui-dis) linear forwards !important; ${MASK}`} }\n`;
    }
    out += "}\n";
    dis.textContent = out;
    hostSel = [...new Set(yes.map((c) => c.host))].filter(okSel).join(",") || NONE;
    stats.hoverRules = yes.length; stats.kills = kill.length;
  }
  const dis = document.createElement("style");
  dis.id = `${ID}-dis`;
  document.head.appendChild(dis);
  const NONE = ":not(*)"; // a selector that matches nothing (closest() needs a valid one)
  let hostSel = NONE;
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

  // keys revealed by hover: remember the hosts just left and keep [data-tui-leave] on them while they dissolve out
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
  pane.innerHTML = `<div class="msg">connecting to <b>audio-hud</b>…</div>`;
  const msg = pane.querySelector(".msg");
  let frame = null, shown = localStorage.getItem(`${ID}:shown`) !== "0";
  // no server, no pane: it stays out of the layout (hidden, pruned) until a probe finds the server again
  let offline = true;
  pane.classList.add("offline");
  const setOffline = (v) => { if (offline === v) return; offline = v; pane.classList.toggle("offline", v); try { applyLayout(); } catch { /* before the layout exists */ } };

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
      setOffline(false);
    } catch {
      if (frame) { frame.remove(); frame = null; }
      setOffline(true);
    } finally { probing = false; }
  }
  // while it shows, the server is checked now and then: if it goes away the pane goes with it
  let aliveAt = 0;
  async function alive() {
    if (!frame || probing || performance.now() - aliveAt < 5000) return;
    aliveAt = performance.now();
    probing = true;
    try { await fetch(new URL("/theme", HUD_URL), { mode: "no-cors", cache: "no-store", signal: AbortSignal.timeout(3000) }); }
    catch { if (frame) { frame.remove(); frame = null; } setOffline(true); }
    finally { probing = false; }
  }
  function show(v) {
    const changed = v !== shown;
    shown = v;
    localStorage.setItem(`${ID}:shown`, v ? "1" : "0");
    if (button) button.active = v;
    if (v) {
      pane.classList.remove("collapsed");
      applyLayout();
      if (changed) dissolve(pane, "in");
      void connect();
    } else if (changed) {
      // dissolve out first; the collapse (and the iframe, which stops the capture) waits for it
      dissolve(pane, "out", { after: () => { if (shown) return; pane.classList.add("collapsed"); applyLayout(); if (frame) { frame.remove(); frame = null; } } });
    }
  }
  pane.classList.toggle("collapsed", !shown);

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
    { el: () => pane, n: 4, top: true, title: () => "audio-hud", foot: () => "^⌥H hide" },
    { el: () => document.querySelector('[data-testid="now-playing-bar"]')?.closest(".Root > div > div") ?? document.querySelector('[data-testid="now-playing-bar"]')?.parentElement, n: 5, top: true, title: () => "player",
      foot: () => {
        const rep = ["off", "ctx", "one"][Spicetify.Player.getRepeat()] ?? "off";
        return `vol ${Math.round((Spicetify.Player.getVolume() ?? 0) * 100)} · shuf ${Spicetify.Player.getShuffle() ? "on" : "off"} · rep ${rep}`;
      } },
  ];
  // the takeovers get a pane's frame too, numbered [2] (the cell they take), while they show something
  const takeover = (test) => () => {
    const g = grid();
    if (!g) return null;
    for (const e of g.children) {
      if (!test(e) || !e.childElementCount) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 100 && r.height > 100 && getComputedStyle(e).visibility !== "hidden") return e;
    }
    return null;
  };
  const npvTitle = () => `now playing <b>${escapeHtml((document.querySelector('[data-testid="now-playing-widget-v2"] a[href^="/album/"]')?.textContent ?? "").trim().toLowerCase())}</b>`;
  // the expanded now-playing view: up by Spotify's own state on <html> (enter: pre → during → post; exit: pre →
  // during → post, ~1 s each by its timers). Up from "during enter" (its content is in by then) until "pre exit",
  // when it is hidden at once and the panes under it dissolve back.
  const npvUpNow = () => { const h = document.documentElement; return h.hasAttribute("data-cinema-npv-duringenter") || h.hasAttribute("data-cinema-npv-postenter"); };
  const npvTakeover = () => {
    if (!npvUpNow()) return null;
    const g = grid();
    return g ? [...g.children].find((e) => e.getAttribute("data-tui-overlay") === "npv" || (!e.hasAttribute("data-tui-overlay") && /^left-sidebar \//.test(e.dataset.tuiArea ?? ""))) ?? null : null;
  };
  let npvWas = false, npvCovered = ["right"];
  PANES.push(
    { el: npvTakeover, n: 3, optional: true, title: npvTitle, foot: () => "⤡ to shrink" },
    { el: takeover((e) => e.id === "lyrics-cinema"), n: 2, optional: true, title: () => "lyrics", foot: () => "" },
  );
  const frames = new Map(); // pane def → {host, frame, t, f, tv, fv}
  function frameAll() {
    if (!!npvTakeover() !== npvWas) layoutSoon();
    for (const d of PANES) {
      const host = d.el();
      if (!host) {
        const old = frames.get(d);
        if (d.optional && old) { old.frame.remove(); if (old.host.dataset.tuiPane === String(d.n)) delete old.host.dataset.tuiPane; frames.delete(d); }
        continue;
      }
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
      barMo.observe(el, { attributes: true, attributeFilter: ["style", "class"] }); // (React rewrites className on re-render, dropping .tui-solid)
      if (content) barMo.observe(content, { attributes: true, attributeFilter: ["class"] });
      barEl = el; barContent = content; barKey = ""; barShowing = null; // a new page's bar just is, it doesn't dissolve
    }
    const showing = content ? spotifyShows(content) : Number(el.style.opacity || 0) >= 0.5;
    const barCol = col ?? cssColor(over(BAR_SHADE, rgba(getComputedStyle(mv).backgroundColor)));
    const key = `${barCol}|${showing}`;
    if (key === barKey && el.classList.contains("tui-solid") === showing) return;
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
  // ---------- layout: the five panes in any arrangement ----------
  // A tmux-style split tree: a leaf is a pane, a node splits its box in two, side by side ("h") or stacked ("v").
  // The tree is compiled to Spotify's own root grid (grid-template-areas over its existing area names), so no React
  // node is ever moved: only the template changes. Panes that are not there (the HUD while hidden) are pruned first.
  //   drag a pane's [n] title onto another pane: its edge docks beside it, its middle swaps the two;
  //   onto the window's own edge (the outer 24px) it docks along that whole side
  //   Ctrl+Alt+arrow       swap the active pane with its neighbour that way
  //   Ctrl+Alt+Shift+arrow move the active pane to that side of the window
  //   Ctrl+Alt+0           back to the default layout
  const AREA = { lib: "left-sidebar", main: "main-view", right: "right-sidebar", hud: "tui-hud", player: "now-playing-bar" };
  const LEAVES = Object.keys(AREA);
  const NUM = { lib: 1, main: 2, right: 3, hud: 4, player: 5 };
  const DEFAULT_LAYOUT = { d: "v", a: { d: "h", a: "lib", b: { d: "h", a: "main", b: "right" } }, b: { d: "v", a: "hud", b: "player" } };
  const isLeaf = (n) => typeof n === "string";
  const hudUp = () => !pane.classList.contains("collapsed") && !pane.classList.contains("offline");
  const leavesOf = (n) => isLeaf(n) ? [n] : [...leavesOf(n.a), ...leavesOf(n.b)];
  const wellFormed = (n) => isLeaf(n) ? LEAVES.includes(n) : !!n && (n.d === "h" || n.d === "v") && wellFormed(n.a) && wellFormed(n.b);
  const validLayout = (n) => { try { const l = leavesOf(n); return wellFormed(n) && l.length === LEAVES.length && LEAVES.every((k) => l.includes(k)); } catch { return false; } };
  const prune = (n, keep) => {
    if (isLeaf(n)) return keep(n) ? n : null;
    const a = prune(n.a, keep), b = prune(n.b, keep);
    return a && b ? { d: n.d, a, b } : a ?? b;
  };
  const mapLeaves = (n, f) => isLeaf(n) ? f(n) : { d: n.d, a: mapLeaves(n.a, f), b: mapLeaves(n.b, f) };
  // put `id` beside `target` (a leaf, or the whole tree when target is null) on side `edge`
  const besides = (node, id, edge) => edge === "l" ? { d: "h", a: id, b: node } : edge === "r" ? { d: "h", a: node, b: id }
    : edge === "t" ? { d: "v", a: id, b: node } : { d: "v", a: node, b: id };
  function moved(tree, id, target, edge) {
    if (edge === "swap") return mapLeaves(tree, (k) => k === id ? target : k === target ? id : k);
    const rest = prune(tree, (k) => k !== id);
    if (!rest) return tree;
    return target == null ? besides(rest, id, edge) : mapLeaves(rest, (k) => k === target ? besides(k, id, edge) : k);
  }
  let layout = (() => { try { const l = JSON.parse(localStorage.getItem(`${ID}:layout`) ?? "null"); return validLayout(l) ? l : DEFAULT_LAYOUT; } catch { return DEFAULT_LAYOUT; } })();
  const isDefault = () => JSON.stringify(layout) === JSON.stringify(DEFAULT_LAYOUT);
  function setLayout(next) {
    if (!validLayout(next)) return;
    layout = next;
    if (isDefault()) localStorage.removeItem(`${ID}:layout`); else localStorage.setItem(`${ID}:layout`, JSON.stringify(next));
    applyLayout();
  }

  // the grid children that carry each area (found by their own grid-area, so a pane whose content is gone still has its cell)
  const hostCache = new Map();
  const hostOf = (k) => {
    const g = grid(), c = hostCache.get(k);
    if (c?.isConnected && c.parentElement === g) return c;
    hostCache.delete(k);
    if (!g) return null;
    const byId = { hud: pane, lib: document.getElementById("Desktop_LeftSidebar_Id"), main: document.getElementById("main-view") }[k];
    const h = byId ? (byId.parentElement === g ? byId : null) : [...g.children].find((e) => getComputedStyle(e).gridArea === AREA[k]) ?? null;
    if (h) hostCache.set(k, h);
    return h;
  };
  // Spotify's overlays (toasts, drop targets, lyrics cinema) are placed by the area names' lines; with the panes moved
  // those lines are elsewhere, so they are pinned to the content region instead. Tagged once, from their own value.
  const overlays = new Set();
  function tagOverlays(g) {
    for (const e of g.children) {
      if (e.hasAttribute("data-tui-overlay") || e.hasAttribute("data-tui-pane") || LEAVES.some((k) => hostCache.get(k) === e) || e === pane || e.id === "global-nav-bar"
        || e.id === "Desktop_LeftSidebar_Id" || e.id === "main-view" || Object.values(AREA).includes(getComputedStyle(e).gridArea)) continue;
      const a = getComputedStyle(e).gridArea;
      if (!/left-sidebar|main-view|right-sidebar|now-playing-bar/.test(a)) continue;
      // Spotify's takeovers (the expanded now-playing view spans left-sidebar..right-sidebar; the lyrics cinema) take
      // [2]'s cell, like a page; the rest (toasts, drop targets) keep to the whole content region
      e.setAttribute("data-tui-overlay", e.id === "lyrics-cinema" ? "main" : /^left-sidebar \//.test(a) ? "npv" : "all");
      overlays.add(e);
    }
  }
  // each pane's size along each axis: "fr" takes what is left, "auto" is the pane's own (sidebar width, HUD height ...)
  const W = (k, o) => k === "main" ? "fr" : k === "lib" || k === "right" ? "auto" : o === "col" ? "auto" : "fr";
  const H = (k, o) => k === "hud" || k === "player" ? (o === "col" ? "fr" : "auto") : "fr";
  const layStyle = document.createElement("style");
  layStyle.id = `${ID}-layout`;
  document.head.appendChild(layStyle);
  let layKey = "", lastGrid = null, layRaf = 0;
  const layoutSoon = () => { if (!layRaf) layRaf = nextFrame("layout", () => { layRaf = 0; applyLayout(); }); };
  // Spotify marks each step of its takeovers on <html> (data-cinema-npv-preenter … -postenter … -duringexit):
  // the layout follows them at once (the view gets its cell, the panes under it go or come back)
  const cinemaMo = new MutationObserver(guard("cinemaMo", (ms) => { if (ms.some((m) => /cinema|transition/.test(m.attributeName))) layoutSoon(); }));
  cinemaMo.observe(document.documentElement, { attributes: true });
  const oriented = new Set();
  const sizes = (() => { try { const v = JSON.parse(localStorage.getItem(`${ID}:sizes`) ?? "null"); return { w: { ...(v?.w ?? {}) }, h: { ...(v?.h ?? {}) } }; } catch { return { w: {}, h: {} }; } })();
  const saveSizes = () => { if (Object.keys(sizes.w).length || Object.keys(sizes.h).length) localStorage.setItem(`${ID}:sizes`, JSON.stringify(sizes)); else localStorage.removeItem(`${ID}:sizes`); };
  function applyLayout() {
    const g = grid();
    if (!g || !g.hasAttribute("data-tui-grid")) return;
    const keep = (k) => k === "hud" ? pane.parentElement === g && hudUp() : !!hostOf(k);
    const tree = prune(layout, keep);
    if (!tree) return;
    // boxes on a lattice of halvings: cuts that coincide become one grid line
    const box = {};
    (function lay(n, x0, y0, x1, y1, o) {
      if (isLeaf(n)) { box[n] = { x0, y0, x1, y1, o }; return; }
      if (n.d === "h") { const m = (x0 + x1) / 2; lay(n.a, x0, y0, m, y1, "col"); lay(n.b, m, y0, x1, y1, "col"); }
      else { const m = (y0 + y1) / 2; lay(n.a, x0, y0, x1, m, "row"); lay(n.b, x0, m, x1, y1, "row"); }
    })(tree, 0, 0, 1, 1, "row");
    const ks = Object.keys(box);
    const cuts = (lo, hi) => [...new Set(ks.flatMap((k) => [box[k][lo], box[k][hi]]))].sort((a, b) => a - b);
    const xs = cuts("x0", "x1"), ys = cuts("y0", "y1");
    // a track is "1fr" when a pane spanning exactly it wants the rest, else "auto" (the pane's own size); its owner
    // (the first pane spanning exactly it) is what a drag on its border resizes, and a size dragged into it is kept
    const track = (cs, i, lo, hi, size, axis) => {
      const own = ks.filter((k) => box[k][lo] === cs[i] && box[k][hi] === cs[i + 1]).sort((a, b) => LEAVES.indexOf(a) - LEAVES.indexOf(b));
      const kind = !own.length || own.map((k) => size(k, box[k].o)).includes("fr") ? "fr" : "auto";
      const owner = own[0] ?? null, px = owner ? sizes[axis][`${owner}:${box[owner].o}`] : 0;
      return { kind, owner, css: px > 0 ? `${Math.round(px)}px` : kind === "fr" ? "minmax(0, 1fr)" : "auto" };
    };
    const colT = xs.slice(0, -1).map((_, i) => track(xs, i, "x0", "x1", W, "w"));
    const rowT = ys.slice(0, -1).map((_, i) => track(ys, i, "y0", "y1", H, "h"));
    // an axis with no track that takes the rest would hand the spare room to Spotify's banner / nav rows (they have
    // no size of their own): one track takes it, the HUD's if it owns one, else the last that sizes to its content
    for (const T of [colT, rowT]) {
      if (T.some((t) => t.css.includes("fr"))) continue;
      const free = T.filter((t) => t.css === "auto");
      const t = free.find((t) => t.owner === "hud") ?? free.at(-1);
      if (t) { t.kind = "fr"; t.css = "minmax(0, 1fr)"; t.filled = true; }
    }
    // the HUD fills a row it was handed that way (its own height is then a minimum, not its size)
    const hudFill = rowT.some((t) => t.filled && t.owner === "hud");
    if (pane.hasAttribute("data-tui-fill") !== hudFill) pane.toggleAttribute("data-tui-fill", hudFill);
    const cols = colT.map((t) => t.css), rows = rowT.map((t) => t.css);
    const cell = (x, y) => ks.find((k) => box[k].x0 <= x && x < box[k].x1 && box[k].y0 <= y && y < box[k].y1);
    const cellAt = (i, j) => cell((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2);
    lastGrid = { box, colT, rowT, cellAt };
    const n = cols.length;
    const lines = [`"${Array(n).fill("top-banner").join(" ")}"`, `"${Array(n).fill("global-nav").join(" ")}"`,
      ...rows.map((r, j) => `"${cols.map((_, i) => AREA[cellAt(i, j)]).join(" ")}" ${r}`)];
    const def = isDefault();
    if (!def) tagOverlays(g);
    // Spotify's takeovers, placed from the layout (not from its area names): a box → grid lines (rows after the
    // banner and nav). The expanded now-playing view is [3] grown: [3]'s cell joined with [2]'s when the two make a
    // rectangle nothing else cuts into (as in Spotify's own layout), else [3]'s cell alone; the panes it covers are
    // hidden while it is up. The lyrics screen is a page: [2]'s cell.
    const gridArea = (b) => `${ys.indexOf(b.y0) + 3} / ${xs.indexOf(b.x0) + 1} / ${ys.indexOf(b.y1) + 3} / ${xs.indexOf(b.x1) + 1}`;
    // [3] grown to the biggest rectangle of whole panes that holds it and leaves the player (the controls) out: in
    // Spotify's own layout that is lib + main + [3], as Spotify does; elsewhere whatever the layout gives
    let npvBox = box.right, npvCovers = ["right"];
    if (box.right) {
      const others = ks.filter((k) => k !== "right" && k !== "player");
      let best = 0;
      for (let m = 0; m < 1 << others.length; m++) {
        const set = ["right", ...others.filter((_, i) => m >> i & 1)];
        const u = { x0: Math.min(...set.map((k) => box[k].x0)), y0: Math.min(...set.map((k) => box[k].y0)), x1: Math.max(...set.map((k) => box[k].x1)), y1: Math.max(...set.map((k) => box[k].y1)) };
        const area = (u.x1 - u.x0) * (u.y1 - u.y0);
        const filled = Math.abs(set.reduce((a, k) => a + (box[k].x1 - box[k].x0) * (box[k].y1 - box[k].y0), 0) - area) < 1e-9;
        const cut = ks.some((k) => !set.includes(k) && box[k].x0 < u.x1 && u.x0 < box[k].x1 && box[k].y0 < u.y1 && u.y0 < box[k].y1);
        if (filled && !cut && area > best + 1e-9) { best = area; npvBox = u; npvCovers = set; }
      }
    }
    const npvEl = npvTakeover(), npvUp = !def && !!npvEl;
    if (!!npvEl !== npvWas) { // it came or went: dissolve it in, or what it uncovers; and give it its frame
      npvWas = !!npvEl;
      if (npvEl) dissolve(npvEl, "in");
      else for (const k of npvCovered) { const h = hostOf(k); if (h) dissolve(h, "in"); }
      footSoon();
    }
    for (const k of LEAVES) { const h = hostOf(k), on = npvUp && npvCovers.includes(k); if (h && h.hasAttribute("data-tui-gone") !== on) h.toggleAttribute("data-tui-gone", on); }
    npvCovered = npvCovers;
    const css = `.Root > div[data-tui-grid] { grid-template: ${lines.join("\n    ")} / ${cols.join(" ")} !important; }\n` +
      (def ? "" : `[data-tui-overlay="all"] { grid-area: 3 / 1 / -1 / -1 !important; }\n` +
        (box.main ? `[data-tui-overlay="main"] { grid-area: ${gridArea(box.main)} !important; }\n` : "") +
        (npvBox ? `[data-tui-overlay="npv"] { grid-area: ${gridArea(npvBox)} !important; }\n` : "") +
        `#Desktop_LeftSidebar_Id { grid-area: left-sidebar !important; transform: none !important; }\n[data-tui-gone] { visibility: hidden !important; pointer-events: none !important; }\n[data-tui-gone] * { visibility: hidden !important; }\n` +
        // Spotify hides main and slides the sidebars away while its view is expanded, as the view covers them
        // there; here it covers only the panes it is placed over (data-tui-gone), the rest stay where they are
        `html[data-cinema-npv-postenter] #main-view:not([data-tui-gone]) { display: flex !important; }\n` +
        `#main-view, #Desktop_LeftSidebar_Id, [data-tui-pane="3"] { transform: none !important; }\n` +
        `html:is([data-cinema-npv-preexit], [data-cinema-npv-duringexit]) [data-tui-overlay="npv"] { visibility: hidden !important; }\n` +
        // the expanded view is a pane here, not a full window: it keeps to its cell (Spotify pulls it up under the nav
        // and makes it taller) and the nav and player bar stay (Spotify fades them out while the mouse rests)
        // no slide: Spotify moves it in and out; here it appears at once and dissolves (see frameAll)
        `:is([data-tui-overlay="main"], [data-tui-overlay="npv"]) { margin: 0 !important; height: auto !important; align-self: stretch !important; min-height: 0 !important; contain: size; overflow: clip !important;` +
        ` transform: none !important; translate: none !important; transition: none !important; }\n` +
        `[data-tui-grid]:has(> [data-tui-overlay][data-tui-pane]) > :is(#global-nav-bar, [data-tui-pane]:not([data-tui-gone])),\n` +
        `[data-tui-grid]:has(> [data-tui-overlay][data-tui-pane]) :is([data-testid="now-playing-bar"], [data-tui-overlay][data-tui-pane] > :first-child) { opacity: 1 !important; visibility: visible !important; }\n`);
    const attrs = ks.map((k) => [k, box[k].o]);
    const lib = hostOf("lib");
    if (lib) { // the collapsed (covers-only) library turns into a sideways shelf when it lies in a row
      const mini = (parseFloat(lib.style.getPropertyValue("--left-sidebar-width")) || 999) < 120;
      if (lib.hasAttribute("data-tui-mini") !== mini) lib.toggleAttribute("data-tui-mini", mini);
      oriented.add(lib);
    }
    vmPlace(); coverSync();
    const key = css + JSON.stringify(attrs);
    handlesSoon();
    if (key === layKey) return;
    if (runaway("layout", 150)) return; // (a drag recompiles once a frame: well under this)
    layKey = key;
    layStyle.textContent = css;
    for (const [k, o] of attrs) {
      const h = hostOf(k);
      if (!h) continue;
      handleRo.observe(h);
      if (h.dataset.tuiOrient !== o) h.dataset.tuiOrient = o;
      oriented.add(h);
    }
  }

  // ---- resize: every border between two panes is a handle ----
  // A handle is a run of grid gap that separates two different panes (a pane spanning across a line has none there).
  // Dragging it resizes the side that has a size of its own (a sidebar, the HUD, the player) and leaves the side that
  // takes what is left; when both or neither do, the first one. What a size is depends on the pane:
  //   a sidebar's width as a column: Spotify's own resizer input (its state: collapsing the library still works)
  //   the HUD / the player: their CSS sizes (--tui-hud-w / -h, --tui-player-w), kept as before
  //   anything else: that grid track pinned in px (tui-hud:sizes); double-click a handle to let it go again
  const handleBox = document.createElement("div");
  handleBox.className = "tui-handles";
  document.body.appendChild(handleBox);
  let handleKey = "", handleRaf = 0;
  const handlesSoon = () => { if (!handleRaf) handleRaf = nextFrame("handles", () => { handleRaf = 0; placeHandles(); }); };
  const px = (list) => list.split(" ").map(parseFloat);
  function gridGeom() {
    const g = grid();
    if (!g || !lastGrid) return null;
    const cs = getComputedStyle(g), R = g.getBoundingClientRect();
    const cw = px(cs.gridTemplateColumns), rw = px(cs.gridTemplateRows), gx = parseFloat(cs.columnGap) || 0, gy = parseFloat(cs.rowGap) || 0;
    if (cw.length !== lastGrid.colT.length || rw.length !== lastGrid.rowT.length + 2) return null; // not this template (yet)
    const starts = (ws, o, gap) => { const out = []; let p = o; for (const w of ws) { out.push(p); p += w + gap; } return out; };
    const x0 = R.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), y0 = R.top + parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth);
    return { cw, rw: rw.slice(2), cx: starts(cw, x0, gx), ry: starts(rw, y0, gy).slice(2), gx, gy };
  }
  // the shelf's scale, and covers sharp at that scale: images with a srcset get a `sizes` for the size they are shown
  // at; a lone 64 px album thumbnail is swapped for its 640 px file (keyed on the src, as rows are recycled on scroll)
  function shelfSync() {
    libBarSync();
    const lib = hostOf("lib"), c = lib?.querySelector(".YourLibraryX > :nth-child(2)");
    if (!c) return;
    const mini = lib.hasAttribute("data-tui-mini");
    const k = lib.dataset.tuiOrient === "row" ? (mini ? Math.max(1, c.clientHeight / 72) : Math.max(1.7, c.clientHeight / 90)) : 0;
    const v = k ? k.toFixed(3) : "";
    if (c.style.getPropertyValue("--tui-shelf-k") !== v) { if (v) c.style.setProperty("--tui-shelf-k", v); else c.style.removeProperty("--tui-shelf-k"); }
    if (!k) return;
    shelfEl = c;
    const want = `${Math.round(60 * k)}px`;
    for (const img of c.querySelectorAll('[role="row"] img')) {
      const src = img.getAttribute("src") ?? "";
      if (img.dataset.tuiSrc === src && img.getAttribute("sizes") === want) continue;
      const m = src.match(/image[:/](ab676[0-9a-f]{3}[0-9a-f]{8})([0-9a-f]{40})$/), big = m && BIG[m[1]], id = big && m[2];
      if (id) img.setAttribute("srcset", `https://i.scdn.co/image/${big}${id} 640w`);
      else if (img.dataset.tuiSrc !== undefined && img.dataset.tuiSrc !== src && img.dataset.tuiOwnSet) img.removeAttribute("srcset");
      if (id) img.dataset.tuiOwnSet = "1"; else delete img.dataset.tuiOwnSet;
      if (img.hasAttribute("srcset")) img.setAttribute("sizes", want);
      img.dataset.tuiSrc = src;
    }
  }
  let shelfEl = null;
  // the expanded shelf's header bar: a filter field and a sort key, standing in for Spotify's (folded away in the
  // shelf). The field writes into Spotify's own filter input (native setter + input event, so React sees a user
  // edit); the key shows Spotify's sort label and clicks Spotify's sort button, whose menu opens as usual.
  const libBar = document.createElement("div");
  libBar.className = "tui-libbar";
  libBar.innerHTML = `<label><b>\u{F0349}</b><input type="text" placeholder="filter" spellcheck="false" aria-label="Filter your library"></label><button type="button" title="sort"><span></span><b>\u{2261}</b></button>`;
  const libIn = libBar.querySelector("input"), libSort = libBar.querySelector("button"), libSortLabel = libSort.querySelector("span");
  const realLib = () => {
    const lib = hostOf("lib");
    return { input: lib?.querySelector('input[aria-label^="Type to filter"]'), sort: lib?.querySelector('button[aria-label$=" view"]') };
  };
  on(libIn, "input", () => {
    const { input } = realLib();
    if (!input) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, libIn.value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  on(libIn, "keydown", (e) => { if (e.key === "Escape" && libIn.value) { e.stopPropagation(); libIn.value = ""; libIn.dispatchEvent(new Event("input")); } });
  on(libSort, "click", (e) => { e.stopPropagation(); realLib().sort?.click(); });
  function libBarSync() {
    const lib = hostOf("lib"), col = lib?.querySelector(".YourLibraryX > :first-child");
    const want = lib?.dataset.tuiOrient === "row" && !lib.hasAttribute("data-tui-mini") && col;
    if (!want) {
      if (libBar.isConnected) libBar.remove();
      if (lib?.dataset.tuiOrient === "row") lib.querySelector('button[aria-label="Minimize Your Library"]')?.click();
      return;
    }
    if (libBar.parentElement !== col) col.appendChild(libBar);
    const { input, sort } = realLib();
    setText(libSortLabel, (sort?.getAttribute("aria-label") ?? "").split(",")[0].trim() || "sort");
    // Spotify's full-library mode (⤢) takes the window: it cannot lie in a strip, so a row goes back to the sidebar size
    lib.querySelector('button[aria-label="Minimize Your Library"]')?.click();
    if (input && document.activeElement !== libIn && libIn.value !== input.value) libIn.value = input.value;
  }
  // Spotify image ids are a 16-hex size prefix + the picture: small thumbnail prefixes → the 640 px ones
  const BIG = { ab67616d000011eb: "ab67616d0000b273", ab67616d00004851: "ab67616d0000b273", ab67616d00001e02: "ab67616d0000b273",
    ab67706f00009e8c: "ab67706f00000003", ab67706f00000002: "ab67706f00000003", ab6761610000101f: "ab6761610000e5eb", ab676161000051f4: "ab6761610000e5eb" };
  on(document, "scroll", (e) => { if (shelfEl && e.target instanceof Element && shelfEl.contains(e.target)) handlesSoon(); }, true);
  function placeHandles() {
    shelfSync();
    const G = gridGeom();
    if (!G) { if (handleKey) { handleKey = ""; handleBox.replaceChildren(); } return; }
    const { cellAt } = lastGrid, segs = [];
    const labels = [...document.querySelectorAll(".tui-frame > span")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => [r.left, r.right, r.top, r.bottom]);
    // vertical lines (between columns i and i+1), split into runs of rows where the two sides differ
    for (let i = 0; i + 1 < G.cw.length; i++) {
      for (let j = 0; j < G.rw.length;) {
        if (cellAt(i, j) === cellAt(i + 1, j)) { j++; continue; }
        let e = j;
        while (e + 1 < G.rw.length && cellAt(i, e + 1) !== cellAt(i + 1, e + 1)) e++;
        segs.push(["x", i, G.cx[i] + G.cw[i], G.ry[j], G.gx, G.ry[e] + G.rw[e] - G.ry[j]]);
        j = e + 1;
      }
    }
    for (let j = 0; j + 1 < G.rw.length; j++) {
      for (let i = 0; i < G.cw.length;) {
        if (cellAt(i, j) === cellAt(i, j + 1)) { i++; continue; }
        let e = i;
        while (e + 1 < G.cw.length && cellAt(e + 1, j) !== cellAt(e + 1, j + 1)) e++;
        // the labels drawn on a border ([n] title, status) sit in this gap: the handle runs around them, so they stay grabbable
        const top = G.ry[j] + G.rw[j], right = G.cx[e] + G.cw[e];
        let x = G.cx[i];
        for (const [l, r] of labels.filter(([, , t, b]) => t < top + G.gy && b > top).map(([l, r]) => [l - 4, r + 4]).sort((p, q) => p[0] - q[0])) {
          if (r <= x || l >= right) continue;
          if (l > x) segs.push(["y", j, x, top, l - x, G.gy]);
          x = Math.max(x, r);
        }
        if (right > x) segs.push(["y", j, x, top, right - x, G.gy]);
        i = e + 1;
      }
    }
    const key = JSON.stringify(segs.map((s) => s.map((v) => typeof v === "number" ? Math.round(v) : v)));
    if (key === handleKey) return;
    handleKey = key;
    // same handles, new places: move them (a rebuild mid-drag would drop the pointer capture)
    const kids = handleBox.children;
    if (kids.length === segs.length && segs.every(([ax, i], n) => kids[n].dataset.ax === ax && kids[n].dataset.i === String(i))) {
      segs.forEach(([, , l, t, w, h], n) => Object.assign(kids[n].style, { left: `${l}px`, top: `${t}px`, width: `${w}px`, height: `${h}px` }));
      return;
    }
    if (handleBox.querySelector(".on")) { handleKey = ""; return; } // mid-drag: rebuild once it ends
    handleBox.replaceChildren(...segs.map(([ax, i, l, t, w, h]) => {
      const e = document.createElement("div");
      e.className = `tui-handle ${ax}`;
      e.dataset.ax = ax; e.dataset.i = String(i);
      e.title = "drag to resize · double-click to reset";
      Object.assign(e.style, { left: `${l}px`, top: `${t}px`, width: `${w}px`, height: `${h}px` });
      return e;
    }));
  }
  // what dragging line `i` on axis `ax` resizes: { t (track index), sign, get(), set(px), save(), reset() } or null
  function resizeTarget(ax, i) {
    const T = ax === "x" ? lastGrid.colT : lastGrid.rowT, cands = [i, i + 1];
    if (T[i].kind === "fr" && T[i + 1].kind === "auto") cands.reverse();
    // two own-sized sides (main | right | HUD): the left one already has a border against the flexible pane, so this
    // border is the only way to size the right one
    else if (T[i].kind === "auto" && T[i + 1].kind === "auto" && T[i - 1]?.kind === "fr") cands.reverse();
    for (const t of cands) {
      const k = T[t].owner;
      if (!k) continue;
      const o = lastGrid.box[k].o, sign = t === i ? 1 : -1;
      const cssVar = (name, store) => ({ t, sign, set: (v) => document.documentElement.style.setProperty(name, `${Math.round(v)}px`),
        save: (v) => localStorage.setItem(store, String(Math.round(v))), reset: () => { document.documentElement.style.removeProperty(name); localStorage.removeItem(store); } });
      if (ax === "x" && (k === "lib" || k === "right") && o === "col") {
        const input = hostOf(k)?.querySelector(".LayoutResizer__input");
        if (!input) continue;
        const set = (v) => {
          const c = Math.max(Number(input.min) || 0, Math.min(Number(input.max) || 1e4, v));
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, String(Math.round(c)));
          input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new Event("change", { bubbles: true }));
        };
        return { t, sign, set, save: () => {}, reset: () => {} };
      }
      if (k === "hud" && ax === "x" && o === "col") return cssVar("--tui-hud-w", `${ID}:w`);
      if (k === "hud" && ax === "y" && o === "row") return cssVar("--tui-hud-h", `${ID}:h`);
      if (k === "player" && ax === "x" && o === "col") return cssVar("--tui-player-w", `${ID}:pw`);
      if (k === "player" && ax === "y" && o === "row") continue; // the bar is as tall as its keys
      const axis = ax === "x" ? "w" : "h", key = `${k}:${o}`;
      // the last track that takes what is left is never pinned: the rest of the window would have nowhere to go
      if (T[t].kind === "fr" && !sizes[axis][key] && T.filter((x, n) => n !== t && x.kind === "fr" && !(x.owner && sizes[axis][`${x.owner}:${lastGrid.box[x.owner].o}`])).length === 0) continue;
      return { t, sign, set: (v) => { sizes[axis][key] = Math.round(v); layoutSoon(); }, save: saveSizes,
        reset: () => { delete sizes[axis][key]; saveSizes(); applyLayout(); } };
    }
    return null;
  }
  on(handleBox, "pointerdown", (e) => {
    const h = e.target.closest?.(".tui-handle");
    if (!h || e.button !== 0) return;
    const G = gridGeom(), ax = h.dataset.ax, i = Number(h.dataset.i);
    const tgt = G && resizeTarget(ax, i);
    if (!tgt) return;
    e.preventDefault();
    h.setPointerCapture(e.pointerId);
    h.classList.add("on");
    const ws = ax === "x" ? G.cw : G.rw, s0 = ws[tgt.t], room = ws[i] + ws[i + 1], p0 = ax === "x" ? e.clientX : e.clientY;
    if (frame) frame.style.pointerEvents = "none";
    let last = s0;
    const move = (ev) => {
      last = Math.max(48, Math.min(room - 48, s0 + tgt.sign * ((ax === "x" ? ev.clientX : ev.clientY) - p0)));
      tgt.set(last);
      handlesSoon();
    };
    const up = () => {
      h.removeEventListener("pointermove", move); h.removeEventListener("pointerup", up); h.removeEventListener("pointercancel", up);
      h.classList.remove("on");
      if (frame) frame.style.pointerEvents = "";
      tgt.save(last);
      handlesSoon();
    };
    h.addEventListener("pointermove", move); h.addEventListener("pointerup", up); h.addEventListener("pointercancel", up);
  });
  on(handleBox, "dblclick", (e) => {
    const h = e.target.closest?.(".tui-handle");
    if (!h) return;
    const ax = h.dataset.ax, i = Number(h.dataset.i), T = ax === "x" ? lastGrid.colT : lastGrid.rowT;
    for (const t of [i, i + 1]) { // let go of whatever either side had pinned
      const k = T[t].owner;
      if (!k) continue;
      const axis = ax === "x" ? "w" : "h", key = `${k}:${lastGrid.box[k].o}`;
      if (sizes[axis][key]) { delete sizes[axis][key]; saveSizes(); }
    }
    applyLayout();
  });
  // anything that changes a pane's size (Spotify's own resizers, the window) moves the handles
  const handleRo = new ResizeObserver(guard("handleRo", handlesSoon, 120));
  on(window, "resize", handlesSoon);

  // ---- [5] standing as a column: two vertical meters (ours: Spotify's bars only know horizontal), and the cover at full size ----
  const vmeters = Object.fromEntries(["prog", "vol"].map((k) => {
    const e = document.createElement("div");
    e.className = `tui-vm ${k}`;
    e.innerHTML = `<span class="a"></span><div class="m" title="${k === "prog" ? "seek" : "volume (wheel: ±5)"}"><i></i></div><span class="b"></span>`;
    return [k, e];
  }));
  let vmHost = null, dragFrac = null;
  function vmPlace() {
    const h = hostOf("player");
    if (h && (vmHost !== h || !vmeters.prog.isConnected)) { vmHost = h; h.append(vmeters.prog, vmeters.vol); }
    vmSync();
  }
  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  const setF = (el, f) => { const v = Math.max(0, Math.min(1, f)).toFixed(4); if (el.style.getPropertyValue("--f") !== v) el.style.setProperty("--f", v); };
  function vmSync() {
    if (vmHost?.dataset.tuiOrient !== "col") return;
    let d = 0, p = 0, v = 0;
    try { d = Spicetify.Player.getDuration(); p = Spicetify.Player.getProgress(); v = Spicetify.Player.getVolume() ?? 0; } catch { return; }
    const f = dragFrac ?? (d > 0 ? p / d : 0);
    setF(vmeters.prog.querySelector("i"), f);
    setText(vmeters.prog.querySelector(".a"), `[${mmss(dragFrac != null ? f * d : p)}]`);
    setText(vmeters.prog.querySelector(".b"), `[${mmss(d)}]`);
    setF(vmeters.vol.querySelector("i"), v);
    setText(vmeters.vol.querySelector(".a"), "vol");
    setText(vmeters.vol.querySelector(".b"), String(Math.round(v * 100)));
  }
  // the bar's cover is a 64 px thumbnail: big, it would blur, so the column shows the 640 px one (CSS content on the img)
  function coverSync() {
    const h = hostOf("player");
    if (!h) return;
    let u = "";
    try { u = Spicetify.Player.data?.item?.metadata?.image_xlarge_url ?? ""; } catch { /* not loaded yet */ }
    const id = u.match(/^spotify:image:([0-9a-f]+)$/)?.[1];
    const v = id ? `url("https://i.scdn.co/image/${id}")` : "";
    if (h.style.getPropertyValue("--tui-cover") !== v) { if (v) h.style.setProperty("--tui-cover", v); else h.style.removeProperty("--tui-cover"); }
  }
  for (const [k, el] of Object.entries(vmeters)) {
    const m = el.querySelector(".m");
    const frac = (e) => { const r = m.getBoundingClientRect(), f = (e.clientY - r.top) / r.height; return Math.max(0, Math.min(1, k === "vol" ? 1 - f : f)); };
    // volume follows the pointer; a seek happens once, on release (the meter shows where it will land meanwhile)
    const apply = (f, done) => {
      try {
        if (k === "vol") Spicetify.Player.setVolume(f);
        else if (done) Spicetify.Player.seek(Math.round(f * Spicetify.Player.getDuration()));
      } catch { /* player not ready */ }
      if (k === "prog") dragFrac = done ? null : f;
      vmSync();
    };
    on(m, "pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      m.setPointerCapture(e.pointerId);
      apply(frac(e), false);
      const mv = (ev) => apply(frac(ev), false);
      const end = (ev, ok) => {
        m.removeEventListener("pointermove", mv); m.removeEventListener("pointerup", up); m.removeEventListener("pointercancel", cancel);
        if (ok) apply(frac(ev), true); else { dragFrac = null; vmSync(); }
      };
      const up = (ev) => end(ev, true), cancel = (ev) => end(ev, false);
      m.addEventListener("pointermove", mv); m.addEventListener("pointerup", up); m.addEventListener("pointercancel", cancel);
    });
    if (k === "vol") on(m, "wheel", (e) => {
      e.preventDefault();
      try { Spicetify.Player.setVolume(Math.max(0, Math.min(1, (Spicetify.Player.getVolume() ?? 0) - Math.sign(e.deltaY) * 0.05))); } catch { /* not ready */ }
      vmSync();
    }, { passive: false });
  }
  const vmProgress = guard("vmProgress", () => vmSync(), 200);
  const vmSong = guard("vmSong", () => { coverSync(); vmSync(); }, 50);
  try { Spicetify.Player.addEventListener("onprogress", vmProgress); Spicetify.Player.addEventListener("songchange", vmSong); Spicetify.Player.addEventListener("onvolume", vmSong); } catch { /* old Spicetify: the tick still updates */ }

  // ---- direct manipulation: drag a title ----
  let active = "main"; // the pane the keys act on: the last one pointed at or focused
  const leafOfEl = (el) => { const h = el?.closest?.("[data-tui-pane]"); const n = h ? Number(h.dataset.tuiPane) : 0; return LEAVES.find((k) => NUM[k] === n) ?? null; };
  on(document, "pointerdown", (e) => { const k = leafOfEl(e.target); if (k) active = k; }, true);
  on(document, "focusin", (e) => { const k = leafOfEl(e.target); if (k) active = k; }, true);
  const dropEl = document.createElement("div");
  dropEl.className = "tui-drop";
  dropEl.hidden = true;
  dropEl.innerHTML = "<span></span>";
  document.body.appendChild(dropEl);
  const EDGE_PX = 24;
  // where a drop at (x, y) would put pane `id`: {target, edge, rect} or null
  function dropAt(id, x, y) {
    const g = grid();
    if (!g) return null;
    const gr = g.getBoundingClientRect(), top = Math.max(gr.top, document.querySelector("#global-nav-bar")?.getBoundingClientRect().bottom ?? gr.top);
    const W_ = gr.right - gr.left, H_ = gr.bottom - top;
    // the window's own edges: dock along the whole side
    if (x - gr.left < EDGE_PX) return { target: null, edge: "l", rect: [gr.left, top, W_ / 4, H_], label: "dock left" };
    if (gr.right - x < EDGE_PX) return { target: null, edge: "r", rect: [gr.right - W_ / 4, top, W_ / 4, H_], label: "dock right" };
    if (y - top < EDGE_PX && y >= top) return { target: null, edge: "t", rect: [gr.left, top, W_, H_ / 4], label: "dock top" };
    if (gr.bottom - y < EDGE_PX) return { target: null, edge: "b", rect: [gr.left, gr.bottom - H_ / 4, W_, H_ / 4], label: "dock bottom" };
    for (const k of LEAVES) {
      if (k === id) continue;
      const h = hostOf(k);
      if (!h || (k === "hud" && !hudUp())) continue;
      const r = h.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom || r.width < 1 || r.height < 1) continue;
      const u = (x - r.left) / r.width, v = (y - r.top) / r.height;
      if (u > 0.3 && u < 0.7 && v > 0.3 && v < 0.7) return { target: k, edge: "swap", rect: [r.left, r.top, r.width, r.height], label: `swap with [${NUM[k]}]` };
      const d = { l: u, r: 1 - u, t: v, b: 1 - v }, edge = Object.keys(d).reduce((a, b) => d[a] <= d[b] ? a : b);
      const rect = edge === "l" ? [r.left, r.top, r.width / 2, r.height] : edge === "r" ? [r.left + r.width / 2, r.top, r.width / 2, r.height]
        : edge === "t" ? [r.left, r.top, r.width, r.height / 2] : [r.left, r.top + r.height / 2, r.width, r.height / 2];
      return { target: k, edge, rect, label: `${{ l: "left of", r: "right of", t: "above", b: "below" }[edge]} [${NUM[k]}]` };
    }
    return null;
  }
  on(document, "pointerdown", (e) => {
    if (e.button !== 0 || !e.target.matches?.(".tui-frame .t, .tui-frame .t *")) return;
    const id = leafOfEl(e.target.closest(".tui-frame"));
    if (!id) return;
    e.preventDefault(); e.stopPropagation();
    const t = e.target.closest(".t"), x0 = e.clientX, y0 = e.clientY;
    t.setPointerCapture(e.pointerId);
    let dragging = false, drop = null;
    const host = hostOf(id);
    const stop = () => {
      t.removeEventListener("pointermove", move); t.removeEventListener("pointerup", up); t.removeEventListener("pointercancel", stop);
      removeEventListener("keydown", esc, true);
      document.documentElement.classList.remove("tui-dragging");
      host?.classList.remove("tui-lifted");
      dropEl.hidden = true;
    };
    const move = (ev) => {
      if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      if (!dragging) { dragging = true; document.documentElement.classList.add("tui-dragging"); host?.classList.add("tui-lifted"); }
      drop = dropAt(id, ev.clientX, ev.clientY);
      dropEl.hidden = !drop;
      if (drop) {
        const [l, tp, w, h] = drop.rect;
        Object.assign(dropEl.style, { left: `${l}px`, top: `${tp}px`, width: `${w}px`, height: `${h}px` });
        dropEl.firstChild.textContent = `[${NUM[id]}] ${drop.label}`;
      }
    };
    const up = () => { stop(); if (dragging && drop) { setLayout(moved(layout, id, drop.target, drop.edge)); flash(id); } };
    const esc = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); drop = null; stop(); } };
    t.addEventListener("pointermove", move);
    t.addEventListener("pointerup", up);
    t.addEventListener("pointercancel", stop);
    addEventListener("keydown", esc, true);
  }, true);
  const flash = (k) => { const h = hostOf(k); if (h) dissolve(h, "in"); };

  // ---- keys ----
  const DIRS = { ArrowLeft: "l", ArrowRight: "r", ArrowUp: "t", ArrowDown: "b" };
  // the pane next to `k` on side `dir`: the nearest one that way, preferring the most overlap across
  function neighbour(k, dir) {
    const a = hostOf(k)?.getBoundingClientRect();
    if (!a) return null;
    let best = null, bestScore = -Infinity;
    for (const o of LEAVES) {
      if (o === k || (o === "hud" && !hudUp())) continue;
      const r = hostOf(o)?.getBoundingClientRect();
      if (!r || r.width < 1 || r.height < 1) continue;
      const gap = dir === "l" ? a.left - r.right : dir === "r" ? r.left - a.right : dir === "t" ? a.top - r.bottom : r.top - a.bottom;
      if (gap < -4) continue;
      const overlap = dir === "l" || dir === "r" ? Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top) : Math.min(a.right, r.right) - Math.max(a.left, r.left);
      if (overlap <= 0) continue;
      const score = -gap * 1000 + overlap;
      if (score > bestScore) { bestScore = score; best = o; }
    }
    return best;
  }
  on(document, "keydown", (e) => {
    if (!e.ctrlKey || !e.altKey || e.metaKey) return;
    if (e.key === "0" && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); setLayout(DEFAULT_LAYOUT); return; }
    const dir = DIRS[e.key];
    if (!dir) return;
    e.preventDefault(); e.stopPropagation();
    if (e.shiftKey) { setLayout(moved(layout, active, null, dir)); flash(active); return; }
    const o = neighbour(active, dir);
    if (o) { setLayout(moved(layout, active, o, "swap")); flash(active); }
  }, true);

  tagStructure();
  applyLayout();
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
  const tick = setInterval(guard("tick", () => { dock(); tagStructure(); applyLayout(); frameAll(); syncBar(); entityRamp(); topBar(); if (shown && !frame) void connect(); else void alive(); }, 20), 1000);
  const themeTick = setInterval(guard("theme", () => { void pollTheme(); }, 20), 3000);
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
      for (const e of tagged) for (const a of ["data-tui-grid", "data-tui-thead", "data-tui-sub", "data-tui-area"]) e.removeAttribute(a);
      tagged.clear();
      pane.remove();
      style.remove(); dis.remove(); layStyle.remove(); dropEl.remove(); handleBox.remove(); libBar.remove(); handleRo.disconnect(); cinemaMo.disconnect();
      for (const e of overlays) e.removeAttribute("data-tui-overlay");
      document.querySelectorAll("[data-tui-gone]").forEach((e) => e.removeAttribute("data-tui-gone"));
      for (const e of oriented) { delete e.dataset.tuiOrient; e.removeAttribute("data-tui-mini"); e.style.removeProperty("--tui-cover"); }
      for (const e of Object.values(vmeters)) e.remove();
      for (const [ev, f] of [["onprogress", vmProgress], ["songchange", vmSong], ["onvolume", vmSong]]) { try { Spicetify.Player.removeEventListener(ev, f); } catch { /* gone */ } }
      for (const k of ["--tui-page", "--tui-page-dark"]) document.querySelector("#main-view")?.style.removeProperty(k);
      document.querySelector("#main-view")?.removeAttribute("data-tui-photo");
      for (const k of ["--tui-hud-h", "--tui-hud-w", "--tui-player-w", "--tui-red", "--tui-green", "--tui-yellow", "--tui-blue", "--tui-magenta", "--tui-cyan"]) document.documentElement.style.removeProperty(k);
  };
  window.__tuiHud = { show, stats, dispose: () => disposeFn() };
})();
