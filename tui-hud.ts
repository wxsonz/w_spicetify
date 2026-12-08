// tui-hud: Spotify drawn like a TUI, still used like Spotify. One mono face at one size, box-drawing
// panes with titles and status in their borders, Nerd Font glyphs for icons, [ bracket ] buttons, ░▒▓ dither
// instead of gradients, the terminal's ANSI palette by meaning, no tweening (things that appear or vanish dissolve through the dither). Pictures (covers, headers, Canvas
// video) stay sharp, just framed. audio-hud is docked as pane [4] above the player bar.
// Colours: huewire's (--spice-*), plus its 16 ANSI colours read from the audio-hud server (/theme).
// Safe to evaluate again (node dev.mjs): it removes its previous instance first.
import {
  LEAVES, NUM, LAYOUT_DEFAULT, layout_moved,
} from "./core/layout/index.ts";
import { dither_css } from "./core/dither/index.ts";
import { sheet_css, sheet_glyphs, sheet_glyph_key } from "./core/sheet/index.ts";
import { breaker_make, breaker_browser_world } from "./sys/breaker/index.ts";
import { palette_make } from "./sys/palette/index.ts";
import { dissolve_make } from "./sys/dissolve/index.ts";
import { paint_make, paint_browser_world } from "./sys/paint/index.ts";
import { hover_make, hover_browser_world } from "./sys/hover/index.ts";
import { frames_make, frames_browser_world } from "./sys/frames/index.ts";
import { meters_make, meters_browser_world } from "./sys/meters/index.ts";
import { hud_make, hud_browser_world, hud_url_checked } from "./sys/hud/index.ts";
import { shelf_make, shelf_browser_world } from "./sys/shelf/index.ts";
import { layout_make, layout_browser_world } from "./sys/layout/index.ts";
import { scan_make, scan_browser_world } from "./sys/scan/index.ts";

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

  // ---------- gradients → dither, and the entity pages' one ramp ----------
  // sys/paint (the stylesheet above applies what it sets). The counters are the wiring's (window.__tuiHud.stats).
  const stats = { fast: 0, full: 0, bar: 0, tintScans: 0, ramp: 0 };
  const paint = paint_make(brk, paint_browser_world((key) => { stats[key]++; }, () => topBar(), P));
  const entityRamp = paint.ramp;

  // Spotify's structure tagged, and the nodes it adds painted a batch at a time: sys/scan. (grid and hover are
  // declared below; it only calls them from its timer on.)
  const scan = scan_make(brk, scan_browser_world(() => grid(), paint, () => hover.probe_soon()), ID);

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
  const hud = hud_make(brk, hud_browser_world(ID, HUD_URL, grid, () => layout.apply()), dissolver);
  const pane = hud.el, show = hud.show;

  // ---------- pane frames: [n] title in the top border, status in the bottom one; the top bar and page tint ----------
  // sys/frames. The expanded view and its check are layout's, given as functions (called only after it exists).
  const frames = frames_make(brk, frames_browser_world({
    grid, hud_el: () => pane, npv: () => layout.npv_takeover(), fill_of: (el) => paint.fill_of(el),
    check_layout: () => layout.check_npv(),
    count: (key) => { stats[key]++; },
  }), dissolver);
  const frameAll = frames.frame_all, footSoon = frames.foot_soon, topBar = frames.top_bar;

  // ---------- keep it docked (React may rebuild the root) ----------
  const dock = () => { hud.dock(); scan.tag_grid(); };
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
  // the saved tree applied to the grid, the overlays and the expanded view: sys/layout. meters, shelf and the handles
  // are declared below; it only calls them from a layout on.
  const layout = layout_make(brk, layout_browser_world(ID, {
    grid, pane, hud_up: hud.is_up, npv_changed: () => footSoon(),
    applied: () => { meters.place(); handlesSoon(); }, sized: (h) => handleRo.observe(h),
  }), dissolver);
  const hostOf = layout.host_of, applyLayout = layout.apply, hudUp = hud.is_up;
  // its moves: core/layout (old names kept until the style pass)
  const DEFAULT_LAYOUT = LAYOUT_DEFAULT, moved = layout_moved, setLayout = layout.set_tree;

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
    const lastGrid = layout.last_grid();
    if (!g || !lastGrid) return null;
    const cs = getComputedStyle(g), R = g.getBoundingClientRect();
    const cw = px(cs.gridTemplateColumns), rw = px(cs.gridTemplateRows), gx = parseFloat(cs.columnGap) || 0, gy = parseFloat(cs.rowGap) || 0;
    if (cw.length !== lastGrid.colT.length || rw.length !== lastGrid.rowT.length + 2) return null; // not this template (yet)
    const starts = (ws, o, gap) => { const out = []; let p = o; for (const w of ws) { out.push(p); p += w + gap; } return out; };
    const x0 = R.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), y0 = R.top + parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth);
    return { cw, rw: rw.slice(2), cx: starts(cw, x0, gx), ry: starts(rw, y0, gy).slice(2), gx, gy };
  }
  // the library lying in a row: its scale, its sharp covers and its filter and sort bar: sys/shelf
  const shelf = shelf_make(brk, shelf_browser_world(() => hostOf("lib"), () => handlesSoon()));
  function placeHandles() {
    shelf.sync();
    const G = gridGeom();
    if (!G) { if (handleKey) { handleKey = ""; handleBox.replaceChildren(); } return; }
    const { cellAt } = layout.last_grid(), segs = [];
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
    const lastGrid = layout.last_grid(), sizes = layout.sizes();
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
      return { t, sign, set: (v) => layout.pin_size(axis, key, Math.round(v)), save: layout.save_sizes,
        reset: () => { layout.drop_size(axis, key); applyLayout(); } };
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
    const lastGrid = layout.last_grid();
    const ax = h.dataset.ax, i = Number(h.dataset.i), T = ax === "x" ? lastGrid.colT : lastGrid.rowT;
    for (const t of [i, i + 1]) { // let go of whatever either side had pinned
      const k = T[t].owner;
      if (!k) continue;
      const axis = ax === "x" ? "w" : "h", key = `${k}:${lastGrid.box[k].o}`;
      if (layout.sizes()[axis][key]) layout.drop_size(axis, key);
    }
    applyLayout();
  });
  // anything that changes a pane's size (Spotify's own resizers, the window) moves the handles
  const handleRo = new ResizeObserver(guard("handleRo", handlesSoon, 120));
  on(window, "resize", handlesSoon);

  // ---- [5] standing as a column: two vertical meters (ours: Spotify's bars only know horizontal), and the cover at full size ----
  // the two meters, the cover and the bar's play / volume tags: sys/meters. It is given [5]'s element by the layout.
  const meters = meters_make(brk, meters_browser_world(() => hostOf("player"), NOW));
  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };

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
    const up = () => { stop(); if (dragging && drop) { setLayout(moved(layout.tree(), id, drop.target, drop.edge)); flash(id); } };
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
    if (e.shiftKey) { setLayout(moved(layout.tree(), active, null, dir)); flash(active); return; }
    const o = neighbour(active, dir);
    if (o) { setLayout(moved(layout.tree(), active, o, "swap")); flash(active); }
  }, true);

  scan.tag_structure();
  applyLayout();
  frameAll();
  hud.start();
  palette.start();
  every("tick", () => { dock(); scan.tag_structure(); applyLayout(); frameAll(); meters.sync_bar(); entityRamp(); topBar(); hud.tick(); }, 1000, 20);
  const unlisten = Spicetify.Platform.History?.listen?.(guard("history", () => { hover.navigated(); frames.navigated(); later("h-frames", frameAll, 400); later("h-scan", () => { paint.navigated(); scan.queue_root(); }, 600); later("h-bar", () => { entityRamp(); topBar(); }, 700); }));

  disposeFn = function dispose() {
      if (brk.is_disposed()) return;
      brk.dispose(); // every interval, timer, frame and listener it started
      palette.dispose();
      unlisten?.();
      meters.dispose(); // both meters, the cover, the bar's tags, its player listeners
      dissolver.dispose();
      hover.dispose(); // its sheet, its marks, its head watch
      hud.dispose(); // its button, and the pane off the page
      frames.dispose(); // every frame and pane number, the bar's band, the page tint
      paint.dispose(); // its dithers and their watcher
      scan.dispose(); // its observer and its structure tags
      style.remove(); dropEl.remove(); handleBox.remove(); handleRo.disconnect();
      shelf.dispose(); // its bar, its scale, the pictures' own srcset / sizes
      layout.dispose(); // its sheet, its tags, the sizes a resize set
  };
  window.__tuiHud = { show, stats, dispose: () => disposeFn() };
})();
