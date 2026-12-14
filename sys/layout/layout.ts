// sys/layout: the five panes in any arrangement. A tmux-style split tree
// (core/layout) is compiled to Spotify's own root grid (grid-template-areas
// over its existing area names), so no React node is ever moved: only the
// template changes. Panes that are not there (the HUD while hidden) are
// pruned first.
import type { t_breaker, t_handle } from "../breaker/index.ts";
import type { t_dissolver } from "../dissolve/index.ts";
import {
	AREA, LEAVES, LAYOUT_DEFAULT, layout_valid, layout_prune, layout_staged,
	layout_compile, layout_same, layout_takeover, layout_grid_area,
} from "../../core/layout/index.ts";
import type {
	t_leaf, t_tree, t_box, t_track, t_sizes, t_compiled,
} from "../../core/layout/index.ts";

export type t_layout_el =
{
	readonly id: string;
	readonly isConnected: boolean;
	readonly parentElement: t_layout_el | null;
	readonly children: Iterable<t_layout_el>;
	readonly dataset: { [key: string]: string | undefined };
	readonly classList: { add: (...names: string[]) => void;
		remove: (...names: string[]) => void };
	readonly style:
	{
		getPropertyValue(name: string): string;
		removeProperty(name: string): unknown;
	};
	hasAttribute(name: string): boolean;
	getAttribute(name: string): string | null;
	setAttribute(name: string, value: string): void;
	removeAttribute(name: string): void;
	toggleAttribute(name: string, on: boolean): unknown;
};

type t_layout_name = "layout" | "sizes" | "npv";

export type t_layout_world =
{
	grid: () => t_layout_el | null;
	pane: t_layout_el;
	hud_up: () => boolean;
	by_id: (id: string) => t_layout_el | null;
	grid_area: (el: t_layout_el) => string;
	root: t_layout_el;
	watch_root: (fn: (names: readonly string[]) => void) => () => void;
	load: (name: t_layout_name) => string | null;
	save: (name: t_layout_name, text: string | null) => void;
	expand_npv: () => boolean;
	write_css: (text: string) => void;
	drop_css: () => void;
	gone: () => Iterable<t_layout_el>;
	npv_changed: () => void;
	applied: () => void;
	sized: (el: t_layout_el) => void;
	glide: (change: () => void) => void;
};

type t_layout_inputs = Pick<t_layout_world,
	"grid" | "pane" | "hud_up" | "npv_changed" | "applied" | "sized">;

export type t_layout_grid =
{
	box: Partial<Record<t_leaf, t_box>>;
	colT: readonly t_track[];
	rowT: readonly t_track[];
	cellAt: (col: number, row: number) => t_leaf | undefined;
};

export type t_layout =
{
	apply: () => void;
	soon: () => void;
	set_tree: (next: t_tree) => void;
	tree: () => t_tree;
	sizes: () => Readonly<t_sizes>;
	last_grid: () => t_layout_grid | null;
	pin_size: (axis: "w" | "h", key: string, px: number) => void;
	save_sizes: () => void;
	drop_size: (axis: "w" | "h", key: string) => void;
	host_of: (leaf: t_leaf) => t_layout_el | null;
	npv_takeover: () => t_layout_el | null;
	check_npv: () => void;
	mark_taken: () => void;
	dispose: () => void;
};

const SIZE_PROPS: readonly string[] = Object.freeze(
	["--tui-hud-h", "--tui-hud-w", "--tui-player-w"]);
// how long Spotify may take to show its expand button: looks x gap = 10 s
const NPV_LOOKS = 40;
const NPV_LOOK_MS = 250;

export function layout_make(breaker: t_breaker, world: t_layout_world,
	dissolver: t_dissolver): t_layout
{
	let tree = saved_tree(world.load("layout"));
	const sizes = saved_sizes(world.load("sizes"));
	// the grid children that carry each area (found by their own grid-area,
	// so a pane whose content is gone still has its cell)
	const host_cache = new Map<t_leaf, t_layout_el>();
	const overlays = new Set<t_layout_el>();
	const oriented = new Set<t_layout_el>();
	let was_npv_up = false; // at the last layout
	let npv_covered: readonly t_leaf[] = ["right"];
	let css_key = "";
	let grid_now: t_layout_grid | null = null;
	let frame: t_handle = 0;

	const is_default = (): boolean =>
		JSON.stringify(tree) === JSON.stringify(LAYOUT_DEFAULT);

	const host_of = (leaf: t_leaf): t_layout_el | null =>
	{
		const g = world.grid();
		const cached = host_cache.get(leaf);
		if (cached?.isConnected && cached.parentElement === g)
			return cached;
		host_cache.delete(leaf);
		if (!g)
			return null;
		let by_id: t_layout_el | null = null;
		if (leaf === "hud")
			by_id = world.pane;
		else if (leaf === "lib")
			by_id = world.by_id("Desktop_LeftSidebar_Id");
		else if (leaf === "main")
			by_id = world.by_id("main-view");
		let host: t_layout_el | null = null;
		if (!by_id)
		{
			host = [...g.children]
				.find((e) => world.grid_area(e) === AREA[leaf]) ?? null;
		}
		else if (by_id.parentElement === g)
			host = by_id;
		if (host)
			host_cache.set(leaf, host);
		return host;
	};

	const is_pane = (e: t_layout_el): boolean =>
		LEAVES.some((k) => host_cache.get(k) === e) || e === world.pane
		|| e.id === "global-nav-bar" || e.id === "Desktop_LeftSidebar_Id"
		|| e.id === "main-view";

	// Spotify's overlays (toasts, drop targets, lyrics cinema) are placed by
	// the area names' lines; with the panes moved those lines are elsewhere,
	// so they are pinned to the content region instead. Tagged once, from
	// their own value
	const tag_overlays = (g: t_layout_el): void =>
	{
		for (const e of g.children)
		{
			if (e.hasAttribute("data-tui-overlay") || is_pane(e)
				|| Object.values(AREA).includes(world.grid_area(e)))
				continue;
			const area = world.grid_area(e);
			if (!/left-sidebar|main-view|right-sidebar|now-playing-bar/
				.test(area))
				continue;
			// Spotify's takeovers (the expanded now-playing view spans
			// left-sidebar..right-sidebar; the lyrics cinema) take [2]'s
			// cell, like a page; the rest (toasts, drop targets) keep to the
			// whole content region
			let kind = "all";
			if (e.id === "lyrics-cinema")
				kind = "main";
			else if (/^left-sidebar \//.test(area))
				kind = "npv";
			// a framed child is a pane, not an overlay; but a takeover gets
			// a pane's frame too, and frames may have found it first
			if (kind === "all" && e.hasAttribute("data-tui-pane"))
				continue;
			e.setAttribute("data-tui-overlay", kind);
			overlays.add(e);
		}
	};

	// a takeover that frames gave a pane's frame is up: the grid says so,
	// for the sheet. (An attribute, not a :has() on the grid: with one the
	// browser restyles the whole page at every hover under it)
	const mark_taken = (): void =>
	{
		const g = world.grid();
		if (!g)
			return;
		const is_taken = [...g.children].some((e) =>
			e.hasAttribute("data-tui-overlay")
			&& e.hasAttribute("data-tui-pane"));
		if (g.hasAttribute("data-tui-taken") !== is_taken)
			g.toggleAttribute("data-tui-taken", is_taken);
	};

	// the default places no overlay: Spotify's own areas do. (Not while the
	// expanded view is up: scan gives a tagged child no data-tui-area, so
	// the view is known by its tag alone)
	const untag_overlays = (): void =>
	{
		for (const e of overlays)
			e.removeAttribute("data-tui-overlay");
		overlays.clear();
	};

	// the expanded now-playing view: up by Spotify's own state on <html>
	// (enter: pre → during → post; exit: pre → during → post, ~1 s each by
	// its timers). Up from "during enter" (its content is in by then) until
	// "pre exit", when it is hidden at once and the panes under it dissolve
	// back
	const is_npv_up = (): boolean =>
		world.root.hasAttribute("data-cinema-npv-duringenter")
		|| world.root.hasAttribute("data-cinema-npv-postenter");

	const npv_takeover = (): t_layout_el | null =>
	{
		if (!is_npv_up())
			return null;
		const g = world.grid();
		if (!g)
			return null;
		return [...g.children].find((e) =>
			e.getAttribute("data-tui-overlay") === "npv"
			|| (!e.hasAttribute("data-tui-overlay")
				&& /^left-sidebar \//.test(e.dataset.tuiArea ?? ""))) ?? null;
	};

	// it came or went: dissolve it in, or what it uncovers
	const npv_follow = (view: t_layout_el | null): void =>
	{
		if (!!view === was_npv_up)
			return;
		was_npv_up = !!view;
		// kept for the next start
		world.save("npv", view ? "1" : null);
		if (view)
			dissolver.play(view, "in");
		else
		{
			for (const leaf of npv_covered)
			{
				const host = host_of(leaf);
				if (host)
					dissolver.play(host, "in");
			}
		}
		world.npv_changed(); // and give it its frame
	};

	const apply = (): void =>
	{
		/* 1. the panes that are there */
		const g = world.grid();
		if (!g || !g.hasAttribute("data-tui-grid"))
			return;
		const pruned = layout_prune(tree, (k) =>
		{
			if (k === "hud")
				return world.pane.parentElement === g && world.hud_up();
			return !!host_of(k);
		});
		if (!pruned)
			return;

		/* 2. boxes, tracks, cells and the grid-template text. Stage mode:
		   while the expanded view is up, the HUD is a strip on the player.
		   Computed, never stored */
		const view = npv_takeover();
		let shown = pruned;
		if (view)
			shown = layout_staged(pruned);
		const compiled = layout_compile(shown, sizes);
		const box = compiled.boxes;
		// the HUD fills a row it was handed that way (its own height is then
		// a minimum, not its size)
		const is_filled = compiled.rows
			.some((t) => t.filled && t.owner === "hud");
		if (world.pane.hasAttribute("data-tui-fill") !== is_filled)
			world.pane.toggleAttribute("data-tui-fill", is_filled);
		// the open view is [3] grown over the panes it covers: their cells
		// are its own, so no border runs between them (nothing to drag)
		const take = layout_takeover(compiled);
		const covers: readonly t_leaf[] = take?.covers ?? ["right"];
		grid_now = { box, colT: compiled.cols, rowT: compiled.rows,
			cellAt: (i, j) =>
			{
				const leaf = compiled.cells[j][i];

				if (view && leaf && covers.includes(leaf))
					return "right";
				return leaf;
			} };
		const is_plain = is_default();
		if (!is_plain)
			tag_overlays(g);
		else if (!view)
			untag_overlays();
		mark_taken();

		/* 3. Spotify's takeovers, placed from the layout (not from its area
		   names): the expanded view where core/layout puts it, the panes it
		   covers hidden while it is up */
		npv_follow(view);
		for (const leaf of LEAVES)
		{
			const host = host_of(leaf);
			const is_gone = !is_plain && !!view && covers.includes(leaf);
			if (host && host.hasAttribute("data-tui-gone") !== is_gone)
				host.toggleAttribute("data-tui-gone", is_gone);
		}
		npv_covered = covers;
		let css = ".Root > div[data-tui-grid] { grid-template: "
			+ `${compiled.template} !important; }\n`;
		if (!is_plain)
			css += moved_css(compiled);
		if (view)
			css += OPEN_VIEW_CSS;
		if (view && is_plain)
			css += PLAIN_COVERED_CSS;

		/* 4. the collapsed (covers-only) library turns into a sideways shelf
		   when it lies in a row */
		const attrs = (Object.keys(box) as t_leaf[])
			.map((k) => [k, (box[k] as t_box).o] as const);
		const lib = host_of("lib");
		if (lib)
		{
			const width = lib.style
				.getPropertyValue("--left-sidebar-width");
			const is_mini = (parseFloat(width) || 999) < 120;
			if (lib.hasAttribute("data-tui-mini") !== is_mini)
				lib.toggleAttribute("data-tui-mini", is_mini);
			oriented.add(lib);
		}

		/* 5. write it, if it changed */
		world.applied();
		const key = css + JSON.stringify(attrs);
		if (key === css_key)
			return;
		// (a drag recompiles once a frame: well under this)
		if (breaker.runaway("layout", 150))
			return;
		css_key = key;
		world.write_css(css);
		for (const [leaf, orient] of attrs)
		{
			const host = host_of(leaf);
			if (!host)
				continue;
			world.sized(host);
			if (host.dataset.tuiOrient !== orient)
				host.dataset.tuiOrient = orient;
			oriented.add(host);
		}
	};

	const soon = (): void =>
	{
		if (frame)
			return;
		frame = breaker.next_frame("layout", () =>
		{
			frame = 0;
			apply();
		});
	};

	const set_tree = (next: t_tree): void =>
	{
		if (!layout_valid(next))
			return;
		const change = (): void =>
		{
			tree = next;
			if (is_default())
				world.save("layout", null);
			else
				world.save("layout", JSON.stringify(next));
			apply();
		};
		// the panes glide to another arrangement (decisions/003). Not under
		// the expanded view: it is staged there, and dissolves
		if (layout_same(tree, next) || npv_takeover())
			change();
		else
			world.glide(breaker.guard("glide", change));
	};

	const save_sizes = (): void =>
	{
		if (Object.keys(sizes.w).length || Object.keys(sizes.h).length)
			world.save("sizes", JSON.stringify(sizes));
		else
			world.save("sizes", null);
	};

	// Spotify marks each step of its takeovers on <html>
	// (data-cinema-npv-preenter … -postenter … -duringexit): the layout
	// follows them at once (the view gets its cell, the panes under it go or
	// come back)
	const unwatch = world.watch_root(breaker.guard("cinemaMo", (names) =>
	{
		if (names.some((n) => /cinema|transition/.test(n)))
			soon();
	}));

	// the view was up when Spotify last ran: open it again with Spotify's own
	// button, once. The button comes with Spotify's own first render, later
	// than ours; none in time (the panel closed) is left at that
	const restore_npv = (looks_left: number): void =>
	{
		breaker.later("npv-restore", () =>
		{
			if (is_npv_up() || world.expand_npv() || looks_left <= 1)
				return;
			restore_npv(looks_left - 1);
		}, NPV_LOOK_MS);
	};
	if (world.load("npv") === "1")
		restore_npv(NPV_LOOKS);

	const dispose = (): void =>
	{
		world.drop_css();
		unwatch();
		for (const e of overlays)
			e.removeAttribute("data-tui-overlay");
		world.grid()?.removeAttribute("data-tui-taken");
		for (const e of world.gone())
			e.removeAttribute("data-tui-gone");
		for (const e of oriented)
		{
			delete e.dataset.tuiOrient;
			e.removeAttribute("data-tui-mini");
		}
		for (const name of SIZE_PROPS)
			world.root.style.removeProperty(name);
		world.root.removeAttribute("data-tui-glide");
	};

	return {
		apply, soon, set_tree, save_sizes, host_of, npv_takeover, dispose,
		mark_taken,
		tree: () => tree,
		sizes: () => sizes,
		last_grid: () => grid_now,
		pin_size: (axis, key, px) =>
		{
			sizes[axis][key] = px;
			soon();
		},
		drop_size: (axis, key) =>
		{
			if (!(key in sizes[axis]))
				return;
			delete sizes[axis][key];
			save_sizes();
		},
		check_npv: () =>
		{
			if (!!npv_takeover() !== was_npv_up)
				soon();
		},
	};
}

// Spotify hides main and slides the sidebars away while its view is
// expanded, as the view covers them there; here it covers only the panes it
// is placed over (data-tui-gone), the rest stay where they are. The view is a
// pane here, not a full window: it keeps to its cell (Spotify pulls it up
// under the nav and makes it taller) and the nav and player bar stay (Spotify
// fades them out while the mouse rests). No slide: Spotify moves it in and
// out; here it appears at once and dissolves
const MOVED_CSS =
	"#Desktop_LeftSidebar_Id { grid-area: left-sidebar !important; "
	+ "transform: none !important; }\n"
	+ "[data-tui-gone] { visibility: hidden !important; pointer-events: none "
	+ "!important; }\n"
	+ "[data-tui-gone] * { visibility: hidden !important; }\n"
	+ "html[data-cinema-npv-postenter] #main-view:not([data-tui-gone]) { "
	+ "display: flex !important; }\n"
	+ "#main-view, #Desktop_LeftSidebar_Id, [data-tui-pane=\"3\"] { transform: "
	+ "none !important; }\n"
	+ "html:is([data-cinema-npv-preexit], [data-cinema-npv-duringexit]) "
	+ "[data-tui-overlay=\"npv\"] { visibility: hidden !important; }\n"
	+ ":is([data-tui-overlay=\"main\"], [data-tui-overlay=\"npv\"]) { margin: "
	+ "0 !important; height: auto !important; align-self: stretch !important; "
	+ "min-height: 0 !important; contain: size; overflow: clip !important; "
	+ "transform: none !important; translate: none !important; transition: "
	+ "none !important; }\n"
	// the lyrics screen's own two labels, outside its clip
	+ "[data-tui-overlay=\"main\"] { overflow-clip-margin: 6px !important; }\n"
	+ "[data-tui-grid][data-tui-taken] > "
	+ ":is(#global-nav-bar, [data-tui-pane]:not([data-tui-gone])),\n"
	+ "[data-tui-grid][data-tui-taken] "
	+ ":is([data-testid=\"now-playing-bar\"], "
	+ "[data-tui-overlay][data-tui-pane] > :first-child) { opacity: 1 "
	+ "!important; visibility: visible !important; }\n";

// the open view is [3]'s frame on a grid child of Spotify's. Spotify draws a
// 7.5 px black outline round it, over the 8 px gap and so over the labels in
// the neighbours' borders; and its clip cuts the outer half of its own two
const OPEN_VIEW_CSS =
	"[data-tui-grid] > [data-tui-pane=\"3\"], "
	+ "[data-tui-grid] > [data-tui-pane=\"3\"] > :not(.tui-frame) { outline: 0 "
	+ "!important; }\n"
	+ "[data-tui-grid] > [data-tui-pane=\"3\"] { overflow-clip-margin: 6px "
	+ "!important; }\n";

// on the default the panes under the view are not marked gone, and the top
// half of a label of theirs would show above it
const PLAIN_COVERED_CSS =
	"[data-tui-grid] > :is([data-tui-area=\"left-sidebar\"], "
	+ "[data-tui-area=\"main-view\"], [data-tui-area=\"right-sidebar\"]) > "
	+ ".tui-frame { visibility: hidden !important; }\n";

// the saved tree, checked where it comes in (CODE-6)
function saved_tree(text: string | null): t_tree
{
	try
	{
		const tree: unknown = JSON.parse(text ?? "null");
		if (layout_valid(tree))
			return tree as t_tree;
	}
	catch
	{
		/* not JSON: the default */
	}
	return LAYOUT_DEFAULT;
}

// only finite, positive numbers under a pane's `<leaf>:<orient>` key: what
// goes into the grid template (CODE-6)
function saved_sizes(text: string | null): t_sizes
{
	const sizes: t_sizes = { w: {}, h: {} };
	let saved: Partial<Record<"w" | "h", Record<string, unknown>>> | null;

	try
	{
		saved = JSON.parse(text ?? "null");
	}
	catch
	{
		return sizes;
	}
	for (const axis of ["w", "h"] as const)
	{
		for (const leaf of LEAVES)
		{
			for (const orient of ["row", "col"])
			{
				const key = `${leaf}:${orient}`;
				const px = saved?.[axis]?.[key];

				if (typeof px === "number" && Number.isFinite(px) && px > 0)
					sizes[axis][key] = px;
			}
		}
	}
	return sizes;
}

// what a layout other than Spotify's own needs beside the grid template
function moved_css(compiled: t_compiled): string
{
	const main = compiled.boxes.main;
	const npv = layout_takeover(compiled)?.box;
	let css = "[data-tui-overlay=\"all\"] "
		+ "{ grid-area: 3 / 1 / -1 / -1 !important; }\n";

	if (main)
	{
		css += "[data-tui-overlay=\"main\"] { grid-area: "
			+ `${layout_grid_area(compiled, main)} !important; }\n`;
	}
	if (npv)
	{
		css += "[data-tui-overlay=\"npv\"] { grid-area: "
			+ `${layout_grid_area(compiled, npv)} !important; }\n`;
	}
	return css + MOVED_CSS;
}

export function layout_browser_world(owner_id: string,
	inputs: t_layout_inputs): t_layout_world
{
	const sheet = document.createElement("style");
	const root: unknown = document.documentElement;
	const keys = { layout: `${owner_id}:layout`, sizes: `${owner_id}:sizes`,
		npv: `${owner_id}:npv` };
	const reduced = matchMedia("(prefers-reduced-motion: reduce)");
	// the glides running: the mark on <html> stays until the last is over
	let gliding = 0;

	sheet.id = `${owner_id}-layout`;
	document.head.appendChild(sheet);
	return {
		...inputs,
		root: root as t_layout_el,
		by_id: (id) =>
		{
			const el: unknown = document.getElementById(id);
			return el as t_layout_el | null;
		},
		grid_area: (el) =>
			getComputedStyle(el as unknown as Element).gridArea,
		watch_root: (fn) =>
		{
			const mo = new MutationObserver((records) =>
				fn(records.map((m) => m.attributeName ?? "")));
			mo.observe(document.documentElement, { attributes: true });
			return () => mo.disconnect();
		},
		load: (name) => localStorage.getItem(keys[name]),
		save: (name, text) =>
		{
			if (text === null)
				localStorage.removeItem(keys[name]);
			else
				localStorage.setItem(keys[name], text);
		},
		expand_npv: () =>
		{
			const b = document.querySelector<HTMLElement>(
				"button[aria-label=\"Expand Now Playing view\"]");

			b?.click();
			return b !== null;
		},
		write_css: (text) =>
		{
			sheet.textContent = text;
		},
		drop_css: () => sheet.remove(),
		// a View Transition: the browser draws each named pane (the sheet
		// names them under data-tui-glide) moving from its old box to its
		// new one. `change` runs a frame later, once the old boxes are kept
		glide: (change) =>
		{
			if (reduced.matches || !document.startViewTransition)
			{
				change();
				return;
			}
			const done = (): void =>
			{
				gliding--;
				if (!gliding)
					document.documentElement.removeAttribute("data-tui-glide");
			};
			gliding++;
			document.documentElement.setAttribute("data-tui-glide", "");
			const move = document.startViewTransition(change);
			// (a move another one overtakes is skipped: `ready` rejects,
			// its change has still run)
			move.ready.catch(() => undefined);
			move.finished.then(done, done);
		},
		gone: () =>
		{
			const els: unknown =
				Array.from(document.querySelectorAll("[data-tui-gone]"));
			return els as t_layout_el[];
		},
	};
}
