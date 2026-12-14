// tui-hud: Spotify drawn like a TUI, still used like Spotify. One mono face at
// one size, box-drawing panes with titles and status in their borders, Nerd
// Font glyphs for icons, [ bracket ] buttons, ░▒▓ dither instead of gradients,
// the terminal's ANSI palette by meaning, no tweening (things that appear or
// vanish dissolve through the dither). Pictures (covers, headers, Canvas video)
// stay sharp, just framed. audio-hud is docked as pane [4] above the player
// bar. Colours: huewire's (--spice-*), plus its 16 ANSI colours read from the
// audio-hud server (/theme).
// This file is the wiring only: which folder is made with what, and which runs
// when (FIELDS.md). Safe to evaluate again (node dev.mjs): it removes its
// previous instance first.
import { breaker_make, breaker_browser_world } from "./sys/breaker/index.ts";
import { sheet_make, sheet_browser_world } from "./sys/sheet/index.ts";
import { palette_make, palette_browser_world } from "./sys/palette/index.ts";
import { dissolve_make, dissolve_browser_world }
	from "./sys/dissolve/index.ts";
import { paint_make, paint_browser_world } from "./sys/paint/index.ts";
import type { t_paint_el } from "./sys/paint/index.ts";
import { scan_make, scan_browser_world } from "./sys/scan/index.ts";
import { hover_make, hover_browser_world } from "./sys/hover/index.ts";
import { hud_make, hud_browser_world, hud_url_checked }
	from "./sys/hud/index.ts";
import { frames_make, frames_browser_world } from "./sys/frames/index.ts";
import { layout_make, layout_browser_world } from "./sys/layout/index.ts";
import { lyrics_make, lyrics_browser_world } from "./sys/lyrics/index.ts";
import type { t_layout_el } from "./sys/layout/index.ts";
import { shelf_make, shelf_browser_world } from "./sys/shelf/index.ts";
import { strip_make, strip_browser_world } from "./sys/strip/index.ts";
import { arrange_make, arrange_browser_world } from "./sys/arrange/index.ts";
import { switch_make, switch_browser_world } from "./sys/switch/index.ts";
import { meters_make, meters_browser_world } from "./sys/meters/index.ts";
import { quiet_make, quiet_browser_world } from "./sys/quiet/index.ts";
import type { t_leaf } from "./core/layout/index.ts";

const OWNER_ID = "tui-hud";
// (only=spotify: the pane listens to Spotify alone, whatever audio-hud's own
// window was told to listen to)
const DEFAULT_HUD_URL = "http://127.0.0.1:7787/?embed=1&only=spotify";
const NOW_PLAYING_BAR = "[data-testid=\"now-playing-bar\"]";
// the dissolve's length, also sys/hover's
const DISSOLVE_MS = 180;
const TICK_MS = 1000;

void tui_hud_start();

async function tui_hud_start(): Promise<void>
{
	let dispose_all: (() => void) | null = null;

	/* 1. wait for Spotify, then remove a previous instance */
	while (!document.querySelector("#global-nav-bar")
		|| typeof Spicetify === "undefined" || !Spicetify.Platform
		|| !Spicetify.Player)
		await new Promise((done) => setTimeout(done, 100));
	window.__tuiHud?.dispose?.();

	/* 2. what the folders share */
	// checked where it comes in (CODE-6)
	const hud_url = hud_url_checked(
		localStorage.getItem(`${OWNER_ID}:url`), DEFAULT_HUD_URL);
	// one dither dot = 2 device pixels, so it stays crisp
	const dot_px = Math.max(1, Math.round(2 * devicePixelRatio))
		/ devicePixelRatio;
	const stats: t_tui_stats =
		{ fast: 0, full: 0, bar: 0, tintScans: 0, ramp: 0 };
	const grid = (): HTMLElement | null =>
		document.querySelector("#global-nav-bar")?.parentElement ?? null;

	/* 3. the folders. A function of one made further down is only called
	   after the first run below */
	// every observer, timer, frame and listener: a runaway disposes it all
	const breaker = breaker_make(breaker_browser_world("[tui-hud]"),
		() => dispose_all?.());
	// the main stylesheet
	const sheet = sheet_make(breaker, sheet_browser_world(OWNER_ID),
		{ id: OWNER_ID, dot_px, dissolve_ms: DISSOLVE_MS });
	// huewire's six accents; when it recolours the page, what was drawn
	// from the old colours is drawn again
	const palette = palette_make(breaker, palette_browser_world(),
		new URL("/theme", hud_url).href, () =>
		{
			paint.navigated();
			scan.queue_root();
			paint.ramp();
			frames.top_bar();
		});
	// Spotify's gradients as dithers
	const paint = paint_make(breaker, paint_browser_world(
		(key) => void stats[key]++, () => frames.top_bar(), dot_px));
	// Spotify's structure tagged, its new nodes painted
	const scan = scan_make(breaker, scan_browser_world(grid, paint,
		() => hover.probe_soon()), OWNER_ID);
	// the dither dissolve
	const dissolver = dissolve_make(breaker, dissolve_browser_world(),
		DISSOLVE_MS);
	// Spotify's hover reveals dissolve
	const hover = hover_make(breaker, hover_browser_world(OWNER_ID,
		(rules, kills) =>
		{
			stats.hoverRules = rules;
			stats.kills = kills;
		}), DISSOLVE_MS);
	// the keys in the top bar: the HUD's, and one per arrangement
	const switches = switch_make(breaker, switch_browser_world(OWNER_ID), {
		tree: () => layout.tree(),
		set_tree: (tree) => layout.set_tree(tree),
	});
	// audio-hud as pane [4]
	const hud = hud_make(breaker, hud_browser_world(OWNER_ID, hud_url, {
		grid,
		on_layout: () => layout.apply(),
		make_button: switches.hud_key,
	}), dissolver);
	const hud_el: unknown = hud.el;
	// pane borders, the top bar's band, the page tint
	const frames = frames_make(breaker, frames_browser_world({
		id: OWNER_ID,
		grid,
		hud_el: () => hud_el as HTMLElement,
		npv: () => element(layout.npv_takeover()),
		fill_of: (el) =>
		{
			const painted: unknown = el;
			return paint.fill_of(painted as t_paint_el);
		},
		check_layout: () => layout.check_npv(),
		framed: () => layout.mark_taken(),
		count: (key) => void stats[key]++,
	}), dissolver);
	// the expanded view's lyrics, kept on the line being sung
	const lyrics = lyrics_make(breaker, lyrics_browser_world());
	// keep the pane and the keys docked and the grid tagged (React may
	// rebuild the root)
	const dock = (): void =>
	{
		hud.dock();
		switches.dock();
		scan.tag_grid();
	};
	dock();
	// the five panes in any arrangement
	const layout = layout_make(breaker, layout_browser_world(OWNER_ID, {
		grid: () =>
		{
			const g: unknown = grid();
			return g as t_layout_el | null;
		},
		pane: hud_el as t_layout_el,
		hud_up: hud.is_up,
		npv_changed: () =>
		{
			frames.foot_soon();
			lyrics.follow(layout.npv_takeover());
		},
		applied: () =>
		{
			meters.place();
			arrange.soon();
			switches.sync();
		},
		sized: (el) => arrange.watch(el),
	}), dissolver);
	// the library in a row as a shelf
	const shelf = shelf_make(breaker, shelf_browser_world(
		() => host("lib"), () => arrange.soon()));
	// the library in a row drawn by us, when its key is on
	const strip = strip_make(breaker, strip_browser_world({
		id: OWNER_ID,
		host: () => host("lib"),
		make_button: switches.strip_key,
		placed: () => arrange.soon(),
	}));
	// resize handles, drag-to-dock, move keys
	const arrange = arrange_make(breaker, arrange_browser_world(OWNER_ID, {
		grid,
		hud_up: hud.is_up,
		block_pointer: hud.block_pointer,
		// (the strip first: where it is up, there is no shelf)
		before_place: () =>
		{
			strip.sync();
			shelf.sync();
		},
	}), layout, dissolver);
	// the standing player's meters and the bar's tags
	const meters = meters_make(breaker, meters_browser_world(
		() => host("player"), NOW_PLAYING_BAR));
	// Home's shortcut tiles: their hover is kept from Spotify
	const quiet = quiet_make(breaker, quiet_browser_world());

	/* 4. the first run */
	scan.tag_structure();
	layout.apply();
	frames.frame_all();
	hud.start();
	palette.start();

	/* 5. then: once a second, and after each navigation */
	breaker.every("tick", () =>
	{
		dock();
		scan.tag_structure();
		layout.apply();
		frames.frame_all();
		meters.sync_bar();
		paint.ramp();
		frames.top_bar();
		hud.tick();
	}, TICK_MS, 20);
	const unlisten = Spicetify.Platform.History?.listen?.(
		breaker.guard("history", () =>
		{
			hover.navigated();
			frames.navigated();
			breaker.later("h-frames", frames.frame_all, 400);
			breaker.later("h-scan", () =>
			{
				paint.navigated();
				scan.queue_root();
			}, 600);
			breaker.later("h-bar", () =>
			{
				paint.ramp();
				frames.top_bar();
			}, 700);
		}));

	/* 6. undo all of it; the order is explained in FIELDS.md */
	dispose_all = (): void =>
	{
		if (breaker.is_disposed())
			return;
		breaker.dispose();
		palette.dispose();
		unlisten?.();
		meters.dispose();
		quiet.dispose();
		dissolver.dispose();
		hover.dispose();
		hud.dispose();
		switches.dispose();
		frames.dispose();
		lyrics.dispose();
		paint.dispose();
		scan.dispose();
		sheet.dispose();
		arrange.dispose();
		strip.dispose();
		shelf.dispose();
		layout.dispose();
	};
	window.__tuiHud =
		{ show: hud.show, stats, dispose: () => dispose_all?.() };

	// the element behind what layout hands out
	function element(el: t_layout_el | null): HTMLElement | null
	{
		const found: unknown = el;
		return found as HTMLElement | null;
	}

	function host(leaf: t_leaf): HTMLElement | null
	{
		return element(layout.host_of(leaf));
	}
}
