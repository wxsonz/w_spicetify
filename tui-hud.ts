// tui-hud: Spotify drawn like a TUI, still used like Spotify. One mono face at one size, box-drawing
// panes with titles and status in their borders, Nerd Font glyphs for icons, [ bracket ] buttons, ░▒▓ dither
// instead of gradients, the terminal's ANSI palette by meaning, no tweening (things that appear or vanish dissolve through the dither). Pictures (covers, headers, Canvas
// video) stay sharp, just framed. audio-hud is docked as pane [4] above the player bar.
// Colours: huewire's (--spice-*), plus its 16 ANSI colours read from the audio-hud server (/theme).
// Safe to evaluate again (node dev.mjs): it removes its previous instance first.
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
import { arrange_make, arrange_browser_world } from "./sys/arrange/index.ts";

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
  const { guard, later, every } = brk;

  // one dither dot = 2 device pixels, so it stays crisp (the patterns: core/dither)
  const P = Math.max(1, Math.round(2 * devicePixelRatio)) / devicePixelRatio;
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
  // the saved tree applied to the grid, the overlays and the expanded view: sys/layout. meters, shelf and arrange
  // are declared below; it only calls them from a layout on.
  const layout = layout_make(brk, layout_browser_world(ID, {
    grid, pane, hud_up: hud.is_up, npv_changed: () => footSoon(),
    applied: () => { meters.place(); arrange.soon(); }, sized: (h) => arrange.watch(h),
  }), dissolver);
  const hostOf = layout.host_of, applyLayout = layout.apply;

  // the library lying in a row: its scale, its sharp covers and its filter and sort bar: sys/shelf
  const shelf = shelf_make(brk, shelf_browser_world(() => hostOf("lib"), () => arrange.soon()));
  // the resize handles, the title drag-to-dock and the move keys, all requests to layout: sys/arrange
  const arrange = arrange_make(brk, arrange_browser_world(ID, {
    grid, hud_up: hud.is_up, block_pointer: hud.block_pointer, before_place: shelf.sync,
  }), layout, dissolver);

  // ---- [5] standing as a column: two vertical meters (ours: Spotify's bars only know horizontal), and the cover at full size ----
  // the two meters, the cover and the bar's play / volume tags: sys/meters. It is given [5]'s element by the layout.
  const meters = meters_make(brk, meters_browser_world(() => hostOf("player"), NOW));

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
      style.remove();
      arrange.dispose(); // its handles, drop target and size watch, and a drag in progress
      shelf.dispose(); // its bar, its scale, the pictures' own srcset / sizes
      layout.dispose(); // its sheet, its tags, the sizes a resize set
  };
  window.__tuiHud = { show, stats, dispose: () => disposeFn() };
})();
