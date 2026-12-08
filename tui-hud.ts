// tui-hud: Spotify drawn like a TUI, still used like Spotify. One mono face at one size, box-drawing
// panes with titles and status in their borders, Nerd Font glyphs for icons, [ bracket ] buttons, ░▒▓ dither
// instead of gradients, the terminal's ANSI palette by meaning, no tweening (things that appear or vanish dissolve through the dither). Pictures (covers, headers, Canvas
// video) stay sharp, just framed. audio-hud is docked as pane [4] above the player bar.
// Colours: huewire's (--spice-*), plus its 16 ANSI colours read from the audio-hud server (/theme).
// Safe to evaluate again (node dev.mjs): it removes its previous instance first.
import {
  AREA, LEAVES, NUM, LAYOUT_DEFAULT, layout_valid, layout_prune, layout_moved,
  layout_compile, layout_grid_area, layout_takeover,
} from "./core/layout/index.ts";
import { dither_css } from "./core/dither/index.ts";
import {
  colour_parse, colour_over, colour_css, colour_first_gradient, colour_gradient_ends, colour_ramp,
} from "./core/colour/index.ts";
import { images_big_src } from "./core/images/index.ts";
import { sheet_css, sheet_glyphs, sheet_glyph_key } from "./core/sheet/index.ts";
import { breaker_make, breaker_browser_world } from "./sys/breaker/index.ts";
import { palette_make } from "./sys/palette/index.ts";
import { dissolve_make } from "./sys/dissolve/index.ts";
import { hover_make, hover_browser_world } from "./sys/hover/index.ts";
import { hud_make, hud_browser_world, hud_url_checked } from "./sys/hud/index.ts";

(async function tuiHud() {
  const ID = "tui-hud";
  // checked where it comes in (CODE-6): anything but an http(s) URL falls back to the local server
  const HUD_URL = hud_url_checked(localStorage.getItem(`${ID}:url`), "http://127.0.0.1:7787/?embed=1");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  while (!document.querySelector("#global-nav-bar") || !window.Spicetify?.Platform || !Spicetify.Player) await sleep(100);

  window.__tuiHud?.dispose?.();

  // ---------- circuit breaker: nothing here may ever be able to spin ----------
  // Every observer callback, every timer / frame / interval handler and every listener goes through the breaker
  // (sys/breaker): more than `limit` calls within one second means a feedback loop, and the whole extension disposes
  // itself instead of freezing Spotify. After that, everything is a no-op. Old local names kept until the style pass.
  let disposeFn = null;
  const brk = breaker_make(breaker_browser_world("[tui-hud]"), () => disposeFn?.());
  const { runaway, guard, later, cancel, on, every } = brk, nextFrame = brk.next_frame, isDead = brk.is_dead;

  // ---------- dither: 8×8 Bayer ordered dither, one dot = 2 device pixels so it stays crisp ----------
  // A vertical ramp done exactly: the dots of threshold level t (1 in every 8×8 cell) are lit wherever the ramp is
  // above t, i.e. down to (1 − t) of the height. 64 levels, each switching at its own height = no bands, and as
  // pure SVG (no viewBox, % heights) it fits any box at any size.
  const P = Math.max(1, Math.round(2 * devicePixelRatio)) / devicePixelRatio;
  // the patterns themselves: core/dither; drawn once per fill and kind, kept here
  const dithers = new Map();
  // kind: "fade" (fill at the top → nothing at the bottom), "rise" (the reverse), or a number = even coverage
  const dither = (kind, fill = "#000") => {
    const key = `${fill}|${kind}`;
    if (!dithers.has(key)) dithers.set(key, dither_css(kind, fill, P));
    return dithers.get(key);
  };
  // ---------- the stylesheet: its text is core/sheet; here, what it needs measured or read ----------
  // The Nerd Font's glyphs are not centred in their advance box or in the line box (their ink hangs right / sits high), so
  // each icon is shifted by what its own ink says: horizontally ink centre vs advance centre, vertically ink centre vs the
  // middle of the line box (line-height 1, ascent / descent rounded the way layout does). Measured with canvas at 16x.
  const LINE_FIX = 0.55; // px: what the model above misses (measured on screen, see the pixel checks)
  const glyphShift = (cp, px) => {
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
    return out;
  };
  const DIS_MS = 180; // the dissolve's length, also sys/dissolve's and sys/hover's
  const NOW = '[data-testid="now-playing-bar"]';
  const css = sheet_css({
    id: ID, dot_px: P, dissolve_ms: DIS_MS,
    hud_h_px: Number(localStorage.getItem(`${ID}:h`)) || 200,
    hud_w_px: Number(localStorage.getItem(`${ID}:w`)) || 420,
    player_w_px: Number(localStorage.getItem(`${ID}:pw`)) || 380,
    shifts: new Map(sheet_glyphs().map((g) => [sheet_glyph_key(g.codepoint, g.size_px), glyphShift(g.codepoint, g.size_px)])),
  });
  const style = document.createElement("style");
  style.id = `${ID}-css`;
  style.textContent = css;
  document.head.appendChild(style);

  // ---------- ANSI palette from huewire (via the HUD server, which already serves it to the HUD) ----------
  // polled every 3 s from the first run on, through the breaker: sys/palette (its dispose takes the six accents off)
  const palette = palette_make(brk, {
    fetch_text: async (url) => (await fetch(url, { cache: "no-store" })).text(),
    is_dark: () => matchMedia("(prefers-color-scheme: dark)").matches,
    style: document.documentElement.style,
  }, new URL("/theme", HUD_URL).href);

  // ---------- gradients → dither: find them by computed style (Spotify's class names are hashed) ----------
  let seen = new WeakSet();
  // colours and gradients: core/colour (old names kept until the style pass)
  const rgba = colour_parse, over = colour_over, cssColor = colour_css, firstGradient = colour_first_gradient;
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
    const r = colour_ramp(f.c0, f.c1, rgba(el.style.backgroundColor));
    put2(el, f, r.kind, r.dot, r.bg);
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
    const ends = colour_gradient_ends(firstGradient(bi)); // top-to-bottom, two stops or more
    if (!ends || el.getBoundingClientRect().height < 32) return done("none");
    const ramp = colour_ramp(ends[0], ends[1], base);
    // a positioned element without a ::before of its own can draw the dither from a pseudo-element (two colours + a
    // shared mask); a static one (its pseudo would sit in the wrong box) or one using ::before keeps the inline SVG
    const pe = cs.position !== "static" && ["none", "normal"].includes(getComputedStyle(el, "::before").content);
    if (pe) {
      const f = { c0: ends[0], c1: ends[1], inline: !!el.style.backgroundColor, kind: "", dot: "", bg: "" };
      info.set(el, f);
      el.style.removeProperty("--tui-dimg");
      return put2(el, f, ramp.kind, ramp.dot, ramp.bg);
    }
    return done(dither(ramp.kind, ramp.dot), ramp.bg);
  }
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
    hover.probe_soon();
  });
  // elements only: a Text node swap (our own pane footers, every second and every scrolled frame) is not news
  const queueScan = (n) => { if (n.nodeType !== 1) return; pending.add(n); if (!scanTimer) scanTimer = later("scan", flush, 250); };
  const rootEl = document.querySelector(".Root") ?? document.body;
  const mo = new MutationObserver(guard("mo", (ms) => { for (const m of ms) for (const n of m.addedNodes) queueScan(n); }, 600));
  mo.observe(rootEl, { childList: true, subtree: true });
  queueScan(rootEl);

  // ---------- dissolve runtime: classes that play the animation, always taken off again ----------
  // sys/dissolve: dir "in" | "out"; extra = classes kept for the duration; after() runs when the dissolve is over (at
  // once if motion is reduced). Old local names kept until the style pass.
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const dissolver = dissolve_make(brk, {
    reduced_motion: () => reduced.matches,
    restart: (el) => { void el.offsetWidth; }, // restart the animation if one was cut short
  }, DIS_MS);
  const dissolve = dissolver.play;
  // ---------- hover → dissolve, for everything ----------
  // Spotify's own hover reveals dissolve, its highlights are one colour, its hover bumps are off: sys/hover
  const hover = hover_make(brk, hover_browser_world(ID, (rules, kills) => { stats.hoverRules = rules; stats.kills = kills; }), DIS_MS);

  // ---------- the HUD pane ----------
  const grid = () => document.querySelector("#global-nav-bar")?.parentElement;
  // the pane, its iframe (the HUD itself, only while shown and its server answers) and its toggle (a player-bar
  // button and Ctrl+Alt+H): sys/hud. Old local names kept until the style pass.
  const hud = hud_make(brk, hud_browser_world(ID, HUD_URL, grid, () => applyLayout()), dissolver);
  const pane = hud.el, show = hud.show;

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
  const dock = () => { hud.dock(); const g = grid(); if (g?.parentElement?.classList.contains("Root")) tag(g, "data-tui-grid", true); };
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
  // the tree, its checks and moves: core/layout (old names kept until the style pass)
  const DEFAULT_LAYOUT = LAYOUT_DEFAULT;
  const prune = layout_prune, validLayout = layout_valid, moved = layout_moved;
  const hudUp = hud.is_up;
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
    // boxes, tracks, cells and the grid-template text: core/layout
    const compiled = layout_compile(tree, sizes);
    const box = compiled.boxes, ks = Object.keys(box), colT = compiled.cols, rowT = compiled.rows;
    // the HUD fills a row it was handed that way (its own height is then a minimum, not its size)
    const hudFill = rowT.some((t) => t.filled && t.owner === "hud");
    if (pane.hasAttribute("data-tui-fill") !== hudFill) pane.toggleAttribute("data-tui-fill", hudFill);
    const cellAt = (i, j) => compiled.cells[j][i];
    lastGrid = { box, colT, rowT, cellAt };
    const def = isDefault();
    if (!def) tagOverlays(g);
    // Spotify's takeovers, placed from the layout (not from its area names): the expanded now-playing view where
    // core/layout puts it (the panes it covers are hidden while it is up); the lyrics screen is a page: [2]'s cell
    const gridArea = (b) => layout_grid_area(compiled, b);
    const take = layout_takeover(compiled);
    const npvBox = take?.box, npvCovers = take?.covers ?? ["right"];
    const npvEl = npvTakeover(), npvUp = !def && !!npvEl;
    if (!!npvEl !== npvWas) { // it came or went: dissolve it in, or what it uncovers; and give it its frame
      npvWas = !!npvEl;
      if (npvEl) dissolve(npvEl, "in");
      else for (const k of npvCovered) { const h = hostOf(k); if (h) dissolve(h, "in"); }
      footSoon();
    }
    for (const k of LEAVES) { const h = hostOf(k), on = npvUp && npvCovers.includes(k); if (h && h.hasAttribute("data-tui-gone") !== on) h.toggleAttribute("data-tui-gone", on); }
    npvCovered = npvCovers;
    const css = `.Root > div[data-tui-grid] { grid-template: ${compiled.template} !important; }\n` +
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
    for (const img of shelfOrig.keys()) if (!img.isConnected) shelfOrig.delete(img); // rows scrolled away: nothing to give back
    for (const img of c.querySelectorAll('[role="row"] img')) {
      const src = img.getAttribute("src") ?? "";
      // (one tagged by an earlier instance is recorded as it stands: what it had before that is not known)
      if (!shelfOrig.has(img)) shelfOrig.set(img, { srcset: img.getAttribute("srcset"), sizes: img.getAttribute("sizes") });
      if (img.dataset.tuiSrc === src && img.getAttribute("sizes") === want) continue;
      const id = images_big_src(src); // the 640 px picture: core/images
      if (id) img.setAttribute("srcset", `${id} 640w`);
      else if (img.dataset.tuiSrc !== undefined && img.dataset.tuiSrc !== src && img.dataset.tuiOwnSet) img.removeAttribute("srcset");
      if (id) img.dataset.tuiOwnSet = "1"; else delete img.dataset.tuiOwnSet;
      if (img.hasAttribute("srcset")) img.setAttribute("sizes", want);
      img.dataset.tuiSrc = src;
    }
  }
  let shelfEl = null;
  const shelfOrig = new Map(); // shelf <img> → its own { srcset, sizes } before we first touched it (dispose gives them back)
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
    hud.block_pointer(true);
    let last = s0;
    const move = (ev) => {
      last = Math.max(48, Math.min(room - 48, s0 + tgt.sign * ((ax === "x" ? ev.clientX : ev.clientY) - p0)));
      tgt.set(last);
      handlesSoon();
    };
    const up = () => {
      h.removeEventListener("pointermove", move); h.removeEventListener("pointerup", up); h.removeEventListener("pointercancel", up);
      h.classList.remove("on");
      hud.block_pointer(false);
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
  hud.start();
  palette.start();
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
  every("tick", () => { dock(); tagStructure(); applyLayout(); frameAll(); syncBar(); entityRamp(); topBar(); hud.tick(); }, 1000, 20);
  const unlisten = Spicetify.Platform.History?.listen?.(guard("history", () => { hover.navigated(); tintEl = null; tintMissAt = -1e9; later("h-frames", frameAll, 400); later("h-scan", () => { seen = new WeakSet(); queueScan(rootEl); }, 600); later("h-bar", () => { entityRamp(); topBar(); }, 700); }));

  disposeFn = function dispose() {
      if (brk.is_disposed()) return;
      brk.dispose(); // every interval, timer, frame and listener it started
      palette.dispose();
      mo.disconnect(); barMo.disconnect(); styleMo.disconnect();
      unlisten?.();
      for (const ev of PEV) { try { Spicetify.Player.removeEventListener(ev, syncSoon); } catch { /* gone */ } }
      document.querySelector(NOW)?.removeAttribute("data-tui-play");
      document.querySelector('[data-testid="volume-bar"]')?.removeAttribute("data-tui-vol");
      dissolver.dispose();
      barEl?.classList.remove("tui-solid", "tui-leaving", "tui-in", "tui-out");
      barEl?.style.removeProperty("--tui-bar-c");
      barContent?.classList.remove("tui-in", "tui-out");
      hover.dispose(); // its sheet, its marks, its head watch
      hud.dispose(); // its button, and the pane off the page
      for (const fr of frames.values()) { fr.frame.remove(); delete fr.host.dataset.tuiPane; }
      for (const el of [...touched]) unput(el);
      for (const e of tagged) for (const a of ["data-tui-grid", "data-tui-thead", "data-tui-sub", "data-tui-area"]) e.removeAttribute(a);
      tagged.clear();
      style.remove(); layStyle.remove(); dropEl.remove(); handleBox.remove(); libBar.remove(); handleRo.disconnect(); cinemaMo.disconnect();
      for (const e of overlays) e.removeAttribute("data-tui-overlay");
      document.querySelectorAll("[data-tui-gone]").forEach((e) => e.removeAttribute("data-tui-gone"));
      for (const e of document.querySelectorAll('[style*="--tui-shelf-k"]')) e.style.removeProperty("--tui-shelf-k");
      for (const [img, o] of shelfOrig) {
        for (const a of ["srcset", "sizes"]) { if (o[a] === null) img.removeAttribute(a); else img.setAttribute(a, o[a]); }
        delete img.dataset.tuiSrc; delete img.dataset.tuiOwnSet;
      }
      for (const e of oriented) { delete e.dataset.tuiOrient; e.removeAttribute("data-tui-mini"); e.style.removeProperty("--tui-cover"); }
      for (const e of Object.values(vmeters)) e.remove();
      for (const [ev, f] of [["onprogress", vmProgress], ["songchange", vmSong], ["onvolume", vmSong]]) { try { Spicetify.Player.removeEventListener(ev, f); } catch { /* gone */ } }
      for (const k of ["--tui-page", "--tui-page-dark"]) document.querySelector("#main-view")?.style.removeProperty(k);
      document.querySelector("#main-view")?.removeAttribute("data-tui-photo");
      for (const k of ["--tui-hud-h", "--tui-hud-w", "--tui-player-w"]) document.documentElement.style.removeProperty(k);
  };
  window.__tuiHud = { show, stats, dispose: () => disposeFn() };
})();
