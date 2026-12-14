// core/sheet look: the main stylesheet text, section by section, with the icon
// rules and the dissolve keyframes in their places.
import { dither_css, type t_dither_kind } from "../dither/index.ts";
import { dissolve_rules } from "./dissolve.ts";
import {
	SHEET_ICONS, PAUSE_BIG, PLAY_BIG,
	icon_rules, sheet_glyph_key, split_selectors,
} from "./icons.ts";

const NOW = '[data-testid="now-playing-bar"]';
// readability backings: the page's own (shaded) colour where it has one (set
// on #main-view by topBar), else the plain bg
const BACK = "var(--tui-page-dark, var(--tui-bg))";
// every element a rule below draws BACK on. sys/frames sets the tint on
// exactly these: set on the page instead, every element under it would
// inherit it, and be restyled at each change
export const SHEET_TINTED = [
	"[data-encore-id=\"chip\"]",
	".main-entityHeader-headerText > *",
	"[data-testid=\"action-bar-row\"] button",
	"[data-testid=\"action-bar-row\"] "
		+ "[data-encore-id=\"buttonPrimary\"] > span",
	"[data-testid=\"topbar-content\"] "
		+ "[data-encore-id=\"buttonPrimary\"] > span",
	".view-homeShortcutsGrid-shortcut",
].join(", ");
const BACKHI = `color-mix(in srgb, ${BACK} 80%, var(--tui-fg))`;

export type t_sheet_inputs = {
	id: string; // the HUD pane's element id
	dot_px: number; // one dither dot, CSS px
	dissolve_ms: number;
	hud_h_px: number;
	hud_w_px: number;
	player_w_px: number;
	// each glyph's measured `translate` value, by `sheet_glyph_key`
	shifts: ReadonlyMap<string, string>;
};

export function sheet_css(inputs: t_sheet_inputs): string
{
	const ID = inputs.id;
	const dither = (kind: t_dither_kind) =>
		dither_css(kind, "#000", inputs.dot_px);
	const shift_of = (codepoint: number, size_px: number) =>
	{
		const shift = inputs.shifts.get(sheet_glyph_key(codepoint, size_px));

		assert_measured(shift, codepoint);
		return shift;
	};
	const pause_shift = shift_of(PAUSE_BIG.codepoint, PAUSE_BIG.size_px);
	const play_shift = shift_of(PLAY_BIG.codepoint, PLAY_BIG.size_px);
	// the action row's glyph keys: every icon that sits on a button
	const squares = SHEET_ICONS
		.filter(([selector]) => selector.startsWith("button["))
		.flatMap(([selector]) => split_selectors(selector))
		.map((s) => /* css */ `[data-testid="action-bar-row"] ${s}`)
		.join(",\n");

	return /* css */ `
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
  --tui-m-light: ${dither(0.25)};
  --tui-hud-h: ${inputs.hud_h_px}px;
  --tui-hud-w: ${inputs.hud_w_px}px;
  --tui-player-w: ${inputs.player_w_px}px;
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
[data-testid="tracklist-row"] [aria-colindex="1"] { color: var(--tui-dim) !important; }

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
/* (the height and min-height are lengths: with Spotify's own 100% for both, the grid lays every pane out again at each
   change anywhere in the page, 10 to 30 ms a time (decisions/008); the 600px is the body's own min-height) */
.Root > div[data-tui-grid] {
  background: var(--tui-bg) !important;
  height: max(100vh, 600px) !important;
  min-height: 0 !important;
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
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} { position: absolute !important; inset: 14px 9px 5px !important; top: 14px !important;
  width: auto !important; height: auto !important; min-width: 0 !important; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div { flex-direction: column !important; align-items: center !important; justify-content: center !important;
  gap: 18px; height: 100% !important; padding: 16px 52px !important; box-sizing: border-box; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div > div { width: 100% !important; max-width: none !important; min-width: 0 !important; justify-content: center !important; flex: none !important; }
/* "Playing on <device>" (Spotify adds it under the bar when another device plays): one short line at the foot, not half the pane */
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div:first-child { flex: 1 1 0 !important; min-height: 0 !important; height: auto !important; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div + div { flex: none !important; height: auto !important; flex-direction: row !important;
  gap: 1ch; padding: 3px 1ch !important; margin: 0 52px 10px; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div + div > * { margin: 0 !important; }
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="now-playing-widget-v2"] { flex-direction: column !important; align-items: center !important; gap: 10px; text-align: center; width: 100% !important; }
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="now-playing-widget-v2"] > :not([data-testid="cover-art-container"]) { justify-content: center; max-width: 100%; }
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="now-playing-widget-v2"] :is(span, a) { white-space: normal !important; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} [data-testid="cover-art-container"] { width: min(100%, 240px) !important; height: auto !important; aspect-ratio: 1; margin: 0 !important; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} [data-testid="cover-art-container"] :is(div, button, img) { width: 100% !important; height: 100% !important; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} [data-testid="cover-art-container"] img { content: var(--tui-cover); }
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="player-controls"] > :nth-child(2) { display: none !important; }
/* the transport keys and the other keys each sit under a dashed rule with a small label, like the HUD's sections;
   flex would squeeze the play key to a sliver between its two pairs, so every key keeps its size */
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} button { flex: none !important; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div > div:not(:first-child) { position: relative; padding-top: 18px; border-top: 1px dashed var(--tui-line); }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div > div:not(:first-child)::before { position: absolute; top: -0.75em; left: 50%; translate: -50%;
  padding: 0 1ch; background: var(--tui-bg); color: var(--tui-dim); font: 11px/1.5 var(--tui-font); letter-spacing: 0.12em !important; text-transform: uppercase; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div > div:nth-child(2)::before { content: "transport"; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div > div:nth-child(3)::before { content: "keys"; }
/* only the mute key is left of the volume bar here (the right meter is the fader): a keycap like the rest, so the keys make one row */
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="volume-bar"] { width: auto !important; flex: none !important; margin: 0 2px !important; }
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="volume-bar-toggle-mute-button"] { box-sizing: border-box; width: 26px !important; height: 26px !important;
  min-width: 0 !important; min-block-size: 0 !important; padding: 0 !important; border: 1px solid var(--tui-line) !important; color: var(--tui-fg) !important; }
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="volume-bar-toggle-mute-button"]:hover { background: var(--tui-sel) !important; }
[data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div > div:last-child, [data-tui-pane="5"][data-tui-orient="col"] ${NOW} > div > div:last-child > div { flex-wrap: wrap !important; justify-content: center !important; row-gap: 8px; }
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="volume-bar"] > div:not(:first-child), [data-tui-pane="5"][data-tui-orient="col"] [data-testid="volume-bar"]::after { display: none !important; }
/* a narrow player column (under 260px): slimmer meter labels nearer the edges, the play key on its own row over the
   other four, smaller keys and byline, so nothing is cut; long words in the title wrap instead of running out */
[data-tui-pane="5"][data-tui-orient="col"] { container: tui-player / inline-size; }
[data-tui-pane="5"][data-tui-orient="col"] [data-testid="now-playing-widget-v2"] :is(span, a) { overflow-wrap: break-word; }
@container tui-player (max-width: 260px) {
  [data-tui-pane="5"][data-tui-orient="col"] > .tui-vm { width: 6ch; font-size: 10px; }
  [data-tui-pane="5"][data-tui-orient="col"] > .tui-vm.prog { left: 4px; } [data-tui-pane="5"][data-tui-orient="col"] > .tui-vm.vol { right: 4px; }
  [data-tui-pane="5"][data-tui-orient="col"] [data-testid="now-playing-bar"] > div:first-child { padding: 12px 24px !important; gap: 14px; }
  [data-tui-pane="5"][data-tui-orient="col"] [data-testid="now-playing-widget-v2-byline"], [data-tui-pane="5"][data-tui-orient="col"] [data-testid="now-playing-widget-v2-byline"] * { font-size: 11px !important; }
  [data-tui-pane="5"][data-tui-orient="col"] [data-testid="player-controls"] > :first-child { flex-wrap: wrap !important; justify-content: center !important; row-gap: 8px; gap: 0 !important; }
  [data-tui-pane="5"][data-tui-orient="col"] [data-testid="player-controls"] > :first-child > div { gap: 0 !important; margin: 0 !important; }
  [data-tui-pane="5"][data-tui-orient="col"] [data-testid="now-playing-bar"] [data-testid="player-controls"] button { width: 24px !important; height: 24px !important; margin: 0 1px !important; }
  [data-tui-pane="5"][data-tui-orient="col"] [data-testid="now-playing-bar"] [data-testid="player-controls"] > :first-child > button { order: -1; margin: 0 calc(50% - 12px) !important; }
}
.tui-vm { display: none; position: absolute; top: 24px; bottom: 14px; width: 8ch; z-index: 3; flex-direction: column; align-items: center; gap: 6px;
  font: var(--tui-fs)/1 var(--tui-font); color: var(--tui-dim); white-space: nowrap; }
[data-tui-orient="col"] > .tui-vm { display: flex; }
.tui-vm.prog { left: 14px; } .tui-vm.vol { right: 14px; }
.tui-vm .a { color: var(--tui-fg); }
.tui-vm .m { flex: 1; width: 10px; box-sizing: border-box; border: 1px solid var(--tui-line); position: relative; cursor: pointer; touch-action: none; }
.tui-vm .m::before, .tui-vm .m i { content: ""; position: absolute; left: 1px; right: 1px;
  -webkit-mask: linear-gradient(#000 0 3px, transparent 3px) 0 0 / 100% 4px repeat-y; mask: linear-gradient(#000 0 3px, transparent 3px) 0 0 / 100% 4px repeat-y; }
.tui-vm .m::before { top: 2px; bottom: 2px; background: color-mix(in srgb, var(--tui-dim) 35%, transparent); }
.tui-vm .m i { background: linear-gradient(color-mix(in srgb, var(--tui-hot) 30%, transparent), var(--tui-hot)); height: calc((100% - 4px) * var(--f, 0)); }
.tui-vm.prog .m i { top: 2px; }
.tui-vm.vol .m i { background: linear-gradient(var(--tui-hot), color-mix(in srgb, var(--tui-hot) 30%, transparent)); }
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
/* [3] grown (Spotify's expanded view, in whatever cell layout gives it): its lyric lines are set for a view that fills
   the screen (64px), and Spotify follows the song only while the next line starts in a zone it measures from the
   view's height. A line is at most 6% of that height (64px in a 1067px view), so one of up to four rows still lands
   there. cqh: the view is the size container of its scroller; 1em: the size Spotify chose */
[data-tui-grid] > :is([data-tui-overlay="npv"], [data-tui-area^="left-sidebar /"]) [data-overlayscrollbars-viewport] div[dir="auto"] { font-size: min(1em, 6cqh) !important; }
/* [1] library as a row: the shelf runs sideways, its covers as tall as the strip. The list is virtualized on its
   vertical scroll, so it is not re-flowed: its scroller is turned a quarter and scaled by k = strip height / one row
   (JS sets --tui-shelf-k), each cover turned back. Spotify still scrolls it vertically (its layout length is the
   strip's width / k), the wheel moves it along the strip, and sys/shelf tells it how far it is scrolled, so it
   renders the right rows (decisions/004).
   (Only the collapsed, covers-only library: the full list reads fine as a list in a wide strip.) */
#Desktop_LeftSidebar_Id[data-tui-orient="row"] { width: auto !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"] .YourLibraryX { flex-direction: row !important; overflow: hidden !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"] .YourLibraryX > :first-child { flex: none !important; width: 72px; }
/* collapsed: Spotify's header (its two keys, 108px with its padding and gaps) is taller than a short strip, and the
   library would scroll down by a native scrollbar at its right end: the keys close up and share the strip's height */
#Desktop_LeftSidebar_Id[data-tui-orient="row"][data-tui-mini] .YourLibraryX > :first-child > header { height: 100%; box-sizing: border-box;
  padding-block: 4px !important; gap: 0 !important; justify-content: center; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"][data-tui-mini] .YourLibraryX > :first-child > header > div { gap: 0 !important; min-height: 0; flex: 0 1 auto; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"][data-tui-mini] .YourLibraryX > :first-child > header button { min-block-size: 0 !important;
  padding-block: 2px !important; flex: 0 1 auto; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"] .YourLibraryX > :nth-child(2) { flex: 1 1 0 !important; min-width: 0; height: auto !important; position: relative; container-type: size; overflow: hidden; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"] .YourLibraryX > :nth-child(2) > [data-overlayscrollbars-viewport] {
  position: absolute !important; left: 0 !important; top: 0 !important; max-height: none !important;
  width: calc(100cqh / var(--tui-shelf-k, 1)) !important; height: calc(100cqw / var(--tui-shelf-k, 1)) !important;
  transform: translateY(100cqh) rotate(-90deg) scale(var(--tui-shelf-k, 1)); transform-origin: 0 0; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"] .YourLibraryX > :nth-child(2) > .os-scrollbar { display: none !important; }
/* collapsed: each cover turned back upright, grown from 48 to 56 of its 64px slot, in a thin box with air inside it
   (the hot colour on hover); the turn lifts it over the row's click layer, so clicks pass through it to open the item */
#Desktop_LeftSidebar_Id[data-tui-orient="row"][data-tui-mini] [role="row"] [class*="__header-side"] > [class*="__header-side"] { rotate: 90deg; scale: 1.17; pointer-events: none;
  outline: calc(1px / (1.17 * var(--tui-shelf-k, 1))) solid var(--tui-line); outline-offset: calc(2px / (1.17 * var(--tui-shelf-k, 1))); }
#Desktop_LeftSidebar_Id[data-tui-orient="row"][data-tui-mini] [role="row"]:hover [class*="__header-side"] > [class*="__header-side"] { outline-color: var(--tui-hot); }
/* collapsed or expanded: a rule between the header and the covers, and the covers fade out at the end (there are more) */
#Desktop_LeftSidebar_Id[data-tui-orient="row"] .YourLibraryX > :first-child { border-right: 1px solid var(--tui-line); }
#Desktop_LeftSidebar_Id[data-tui-orient="row"] .YourLibraryX > :nth-child(2) { -webkit-mask: linear-gradient(to right, #000 calc(100% - 56px), transparent); }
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
/* Spotify's list renders more rows only when a hidden end of them (its first and last child: a row's worth of
   placeholders) comes into view. sys/shelf takes both ends out for a frame, so the list looks where it is now */
#Desktop_LeftSidebar_Id [data-tui-wake] > :is(:first-child, :last-child) { display: none !important; }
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
/* expanded: the cover in a thin box like the collapsed shelf's; on hover the box and the name take the hot colour */
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"] [class*="list-row__header-side"]:not([class*="flex"]) {
  width: min(52px, calc(var(--R) - 52 * var(--u))) !important; height: min(52px, calc(var(--R) - 52 * var(--u))) !important; margin: 0 !important;
  outline: calc(1 * var(--u)) solid var(--tui-line); outline-offset: calc(2 * var(--u)); }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"]:hover [class*="list-row__header-side"]:not([class*="flex"]) { outline-color: var(--tui-hot); }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"]:hover [class*="list-row__column"] > :first-child * { color: var(--tui-hot) !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"] [class*="list-row__header-side"] :is(div, img) { width: 100% !important; height: 100% !important; }
/* expanded: a click on a card opens it. Spotify's hover layer over the cover (positioned, so above the row's click
   layer) lets clicks through; only its play glyph takes them, as a 24px key in the middle (it was 48px in a corner) */
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"] [class*="list-row__header-side"] div { pointer-events: none !important; }
#Desktop_LeftSidebar_Id[data-tui-orient="row"]:not([data-tui-mini]) [role="row"] [class*="list-row__header-side"] button {
  pointer-events: auto !important; position: absolute !important; inset: 0 !important; margin: auto !important; padding: 0 !important;
  width: min(24px, 100%) !important; height: min(24px, 100%) !important; min-width: 0 !important; min-height: 0 !important; min-inline-size: 0 !important; min-block-size: 0 !important; }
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
/* a new arrangement (a preset, a title dropped, a move key): each pane glides from its old box to its new one, the
   rest of the page stays as it is (decisions/003). The picture of a pane is stretched to its box on the way, so its
   frame stays on the box's edges */
html[data-tui-glide] [data-tui-grid] > [data-tui-area="left-sidebar"] { view-transition-name: tui-lib; }
html[data-tui-glide] [data-tui-grid] > [data-tui-area="main-view"] { view-transition-name: tui-main; }
html[data-tui-glide] [data-tui-grid] > [data-tui-area="right-sidebar"] { view-transition-name: tui-right; }
html[data-tui-glide] [data-tui-grid] > [data-tui-area="tui-hud"] { view-transition-name: tui-hud; }
html[data-tui-glide] [data-tui-grid] > [data-tui-area="now-playing-bar"] { view-transition-name: tui-player; }
html[data-tui-glide]::view-transition-group(*) { animation-duration: var(--tui-dis); animation-timing-function: cubic-bezier(0.2, 0, 0, 1); }
html[data-tui-glide]::view-transition-old(*), html[data-tui-glide]::view-transition-new(*) { animation-duration: var(--tui-dis); height: 100%; object-fit: fill; }
html[data-tui-glide]::view-transition-old(root), html[data-tui-glide]::view-transition-new(root) { animation: none; mix-blend-mode: normal; }
html[data-tui-glide]::view-transition-old(root) { display: none; }

/* [1] library as a row, drawn by us (sys/strip, decisions/006): Spotify's own list is out of sight (not rendered, so
   it costs nothing), ours stands beside it in the pane. A head (filter field, kind key, sort key), then the cards in
   one row that scrolls sideways. A card is as wide as its cover: the strip's height, less two lines of text when
   there is room for them (120px) */
#Desktop_LeftSidebar_Id[data-tui-strip] > nav { display: none !important; }
.tui-strip { position: absolute; inset: 8px 6px 6px 8px; display: flex; gap: 8px; font: var(--tui-fs)/1.3 var(--tui-font); color: var(--tui-fg); }
.tui-strip-head { flex: none; width: 18ch; display: flex; flex-direction: column; justify-content: center; gap: 3px; overflow: hidden; }
.tui-strip-head :is(label, button) { flex: none; height: 20px; box-sizing: border-box; padding: 0 6px; display: flex; align-items: center; gap: 1ch;
  border: 1px solid var(--tui-line); background: var(--tui-bg); font: var(--tui-fs)/1 var(--tui-font) !important; white-space: nowrap; }
.tui-strip-head label { color: var(--tui-dim); cursor: text; }
.tui-strip-head label:focus-within { border-color: var(--tui-hot); color: var(--tui-hot); }
.tui-strip-head label b { font: 400 14px/1 var(--tui-icon); }
.tui-strip-head input { flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0; background: none; color: var(--tui-fg); font: var(--tui-fs)/1 var(--tui-font) !important; }
.tui-strip-head input::placeholder { color: var(--tui-dim); }
.tui-strip-head button { justify-content: space-between; color: var(--tui-fg); cursor: pointer; }
.tui-strip-head button b { color: var(--tui-dim); font-weight: 400; }
.tui-strip-head button:hover { background: var(--tui-sel); }
.tui-strip-row { flex: 1 1 0; min-width: 0; display: flex; gap: 6px; overflow: auto hidden; scrollbar-width: none; container-type: size;
  -webkit-mask: linear-gradient(to right, #000 calc(100% - 56px), transparent); }
.tui-card { flex: none; width: calc(100cqh - 36px); height: 100%; display: flex; flex-direction: column; cursor: pointer; contain: content; outline: 0; }
.tui-card > :is(img, b) { flex: none; width: 100%; aspect-ratio: 1; box-sizing: border-box; border: 1px solid var(--tui-line); object-fit: cover; }
.tui-card > b { display: grid; place-items: center; background: var(--tui-sel); color: var(--tui-dim); font: 400 2em/1 var(--tui-font); text-transform: uppercase; }
.tui-card > img[hidden], .tui-card > b:empty { display: none; }
.tui-card > :is(span, i) { flex: none; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-style: normal; }
.tui-card > span { margin-top: 4px; }
.tui-card > i { color: var(--tui-dim); font-size: 11px; }
.tui-card:is(:hover, :focus-visible) > :is(img, b) { border-color: var(--tui-hot); }
.tui-card:is(:hover, :focus-visible) > span { color: var(--tui-hot); }
/* what plays: a second line inside the cover's border, and its name marked */
.tui-card[data-tui-now] > :is(img, b) { border-color: var(--tui-hot); outline: 1px solid var(--tui-hot); outline-offset: -4px; }
.tui-card[data-tui-now] > span { color: var(--tui-hot); }
.tui-card[data-tui-now] > span::before { content: "\\25B6\\00A0"; }
.tui-card[data-tui-now="paused"] > span::before { content: "\\2016\\00A0"; }
@container (height < 120px) {
  .tui-card { width: 100cqh; }
  .tui-card > :is(span, i) { display: none; }
}

/* the switch row (sys/switch), after the history keys: [hud] on or off, then one key per arrangement. Bracket keys like
   the filter chips: the lit one in the hot colour. Cut from the right before it would reach the search field */
.tui-switch { position: absolute; z-index: 2; left: 124px; top: 0; bottom: 0; display: flex; align-items: center; gap: 1ch;
  max-width: calc(50% - 124px - 290px); overflow: hidden; white-space: nowrap; -webkit-app-region: no-drag; }
.tui-switch button { flex: none; margin: 0; padding: 2px 0; border: 0; cursor: pointer; font: 12px/1.4 var(--tui-font); color: var(--tui-dim); }
.tui-switch button[hidden] { display: none; }
.tui-switch button::before { content: "["; color: var(--tui-line); }
.tui-switch button::after { content: "]"; color: var(--tui-line); }
.tui-switch button:hover { color: var(--tui-fg); }
.tui-switch button[aria-pressed="true"], .tui-switch button[aria-pressed="true"]::before, .tui-switch button[aria-pressed="true"]::after { color: var(--tui-hot); }
.tui-switch button[data-tui-key="hud"] { margin-right: 1ch; }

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
${icon_rules(shift_of)}
/* the transport keys sit one device pixel low in their 28px boxes (measured): lift the glyph by half of this margin */
${NOW} [data-testid="player-controls"] button::before, ${NOW} [data-testid="player-controls"] button > span::before { margin-bottom: 0.8px !important; }
${NOW} button[aria-label*="Shuffle"]::before, ${NOW} button[data-testid="control-button-repeat"]::before { margin-bottom: 1.6px !important; }
[data-testid="action-bar-row"] [data-encore-id="buttonPrimary"][aria-label^="Pause"] > span::before { font-size: 30px !important; translate: ${pause_shift} !important; }
[data-testid="action-bar-row"] [data-encore-id="buttonPrimary"]:not([aria-label^="Pause"]) > span::before { font-size: 30px !important; translate: ${play_shift} !important; }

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
${squares} { width: 32px !important; min-width: 0 !important; padding: 0 !important; }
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
  -webkit-mask: repeating-linear-gradient(90deg, #000 0 3px, transparent 3px 4px); }
[data-testid="progress-bar-background"] > div, [data-testid="volume-bar"] [class*="background"] > div {
  background: color-mix(in srgb, var(--tui-dim) 35%, transparent) !important; }
[data-testid="progress-bar-background"] > div > div, [data-testid="volume-bar"] [class*="background"] > div > div {
  background: linear-gradient(90deg, color-mix(in srgb, var(--tui-hot) 30%, transparent), var(--tui-hot)) !important; }
[data-testid="progress-bar-handle"] { display: none !important; }
[data-testid="playback-position"], [data-testid="playback-duration"] { font-size: var(--tui-fs) !important; white-space: nowrap; }
[data-testid="playback-position"], [data-testid="playback-duration"] { display: block !important; width: auto !important; min-width: 7ch; flex: none; position: static !important; line-height: 12px !important; }
[data-testid="playback-position"] { text-align: right; color: var(--tui-fg) !important; }
[data-testid="playback-duration"] { color: var(--tui-dim) !important; }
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
${dissolve_rules(inputs.dot_px, inputs.dissolve_ms)}`;
}

// a glyph the shell didn't measure is a wiring bug, not an input to handle
function assert_measured(
	shift: string | undefined, codepoint: number): asserts shift is string
{
	if (shift === undefined)
		throw new Error(`sheet: no shift for glyph ${codepoint.toString(16)}`);
}
