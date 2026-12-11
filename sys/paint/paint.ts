// sys/paint: Spotify's gradients drawn as dithers of their own colours, found
// by computed style (its class names are hashed). The dither lives in custom
// properties that a stylesheet rule applies: React rewrites an element's
// inline background-color when Spotify recolours the page (Home follows the
// hovered shortcut), which would replace inline declarations of ours, but it
// leaves custom properties alone.
import type { t_breaker, t_handle } from "../breaker/index.ts";
import {
	colour_parse, colour_over, colour_css, colour_first_gradient,
	colour_gradient_ends, colour_ramp,
} from "../../core/colour/index.ts";
import type { t_rgba, t_ramp } from "../../core/colour/index.ts";
import { dither_css } from "../../core/dither/index.ts";

export type t_paint_el =
{
	readonly isConnected: boolean;
	readonly parentElement: t_paint_el | null;
	readonly children: Iterable<t_paint_el>;
	readonly dataset: { [key: string]: string | undefined };
	readonly style:
	{
		readonly backgroundColor: string;
		getPropertyValue(name: string): string;
		setProperty(name: string, value: string): void;
		removeProperty(name: string): unknown;
	};
	hasAttribute(name: string): boolean;
	contains(other: t_paint_el): boolean;
	querySelector(selector: string): t_paint_el | null;
	querySelectorAll(selector: string): Iterable<t_paint_el>;
	getBoundingClientRect(): { top: number; bottom: number;
		width: number; height: number };
};

export type t_paint_computed =
{
	readonly backgroundImage: string;
	readonly backgroundColor: string;
	readonly position: string;
	readonly content: string;
};

type t_paint_watch =
{
	observe: (el: t_paint_el) => void;
	forget: () => void;
	stop: () => void;
};

export type t_paint_world =
{
	computed: (el: t_paint_el, pseudo?: string) => t_paint_computed;
	main_view: () => t_paint_el | null;
	watch_styles: (fn: (els: readonly t_paint_el[]) => void) => t_paint_watch;
	dot_px: number;
	count: (key: "fast" | "full" | "ramp") => void;
	after_redo: () => void;
};

type t_paint =
{
	classify: (el: t_paint_el) => void;
	ramp: () => void;
	fill_of: (el: t_paint_el) => string | number[] | undefined;
	navigated: () => void;
	dispose: () => void;
};

// a known gradient: its first and last stop, and what was last written
type t_info =
{
	c0: t_rgba;
	c1: t_rgba;
	kind: string;
	dot: string;
	bg: string;
};

type t_colours = { top: t_rgba; bot: t_rgba };

const CLEAR: t_rgba = [0, 0, 0, 0];

export function paint_make(breaker: t_breaker, world: t_paint_world): t_paint
{
	let seen = new WeakSet<t_paint_el>();
	const touched = new Set<t_paint_el>();
	const info = new WeakMap<t_paint_el, t_info>();
	const cur_bg = new WeakMap<t_paint_el, string | number[]>();
	const redo = new Set<t_paint_el>();
	let redo_frame: t_handle = 0;
	const ramps = new WeakMap<t_paint_el, t_colours>();
	const ramp_set = new Set<t_paint_el>();
	const images = new Map<string, string>();

	// Spotify rewrote a touched element's inline style: update it, one run
	// per frame
	const watch = world.watch_styles(breaker.guard("styleMo", (els) =>
	{
		for (const el of els)
		{
			if (touched.has(el))
				redo.add(el);
		}
		if (redo.size && !redo_frame)
			redo_frame = breaker.next_frame("redo", redo_all);
	}));

	// An element we know the gradient of, whose colour is Spotify's inline
	// one, only needs that colour read again (no computed style, no layout);
	// anything else is classified afresh
	function redo_all(): void
	{
		redo_frame = 0;
		const els = [...redo];
		redo.clear();
		for (const el of els)
		{
			if (!el.isConnected)
				continue;
			const f = info.get(el);
			if (f && el.style.backgroundColor)
			{
				world.count("fast");
				recolour(el, f);
			}
			else
			{
				world.count("full");
				classify(el, true);
			}
		}
		ramp();
		world.after_redo();
	}

	const keep_watched = (el: t_paint_el): void =>
	{
		if (touched.has(el))
			return;
		touched.add(el);
		watch.observe(el);
	};

	// the one-image form: element = colour + SVG dots
	const put = (el: t_paint_el, image: string, colour: string): void =>
	{
		el.style.setProperty("--tui-dimg", image);
		el.style.setProperty("--tui-dbg", colour);
		keep_watched(el);
		el.dataset.tuiDith = "";
		delete el.dataset.tuiD2;
		info.delete(el);
		cur_bg.set(el, colour);
		el.style.removeProperty("--tui-dot");
		watch.forget(); // our own writes are not news
	};

	// the colour-independent form: element = bg, ::before = dots; writes
	// only what changed
	const put2 = (el: t_paint_el, f: t_info, r: t_ramp): void =>
	{
		if (f.dot !== r.dot)
		{
			el.style.setProperty("--tui-dot", r.dot);
			f.dot = r.dot;
		}
		if (f.bg !== r.bg)
		{
			el.style.setProperty("--tui-dbg", r.bg);
			f.bg = r.bg;
			cur_bg.set(el, r.bg);
		}
		if (f.kind !== r.kind)
		{
			el.dataset.tuiD2 = r.kind;
			f.kind = r.kind;
		}
		keep_watched(el);
		if ("tuiDith" in el.dataset)
		{
			delete el.dataset.tuiDith;
			el.style.removeProperty("--tui-dimg");
		}
		watch.forget();
	};

	// a gradient's two end colours over the element's fill
	const recolour = (el: t_paint_el, f: t_info): void =>
	{
		const own = ramps.get(el);
		if (own)
		{
			// a piece of the entity ramp: its colours are ours
			put2(el, f, { kind: "fade", dot: colour_css(own.top),
				bg: colour_css(own.bot) });
			return;
		}
		const base = colour_parse(el.style.backgroundColor);
		put2(el, f, colour_ramp(f.c0, f.c1, base));
	};

	const unput = (el: t_paint_el): void =>
	{
		el.style.removeProperty("--tui-dimg");
		el.style.removeProperty("--tui-dbg");
		el.style.removeProperty("--tui-dot");
		touched.delete(el);
		info.delete(el);
		delete el.dataset.tuiDith;
		delete el.dataset.tuiD2;
	};

	const image_of = (r: t_ramp): string =>
	{
		const key = `${r.dot}|${r.kind}`;
		let image = images.get(key);
		if (image === undefined)
		{
			image = dither_css(r.kind, r.dot, world.dot_px);
			images.set(key, image);
		}
		return image;
	};

	// a gradient's top and bottom colours (over the element's own fill)
	// become one colour dithered over the other: lighting on a fill, a header
	// fading into the page and a dark text-overlay on a picture all come out
	// right
	function classify(el: t_paint_el, is_again = false): void
	{
		/* 1. a piece of the entity ramp is ramp()'s; others once */
		if (ramps.has(el))
			return;
		if (!is_again && seen.has(el))
			return;
		seen.add(el);

		/* 2. a rescan: read Spotify's own gradient and colour (the page
		   colour may have changed), so lift ours for a moment */
		const is_lifted = touched.has(el)
			&& ("tuiDith" in el.dataset || "tuiD2" in el.dataset);
		if (is_lifted)
		{
			delete el.dataset.tuiDith;
			delete el.dataset.tuiD2;
		}
		const cs = world.computed(el);
		const image = cs.backgroundImage;
		const own = cs.backgroundColor;
		const base = colour_parse(own);
		if (!image.includes("linear-gradient("))
		{
			if (is_lifted)
				unput(el);
			return;
		}

		/* 3. over a picture: the overlay off, the picture stays sharp */
		const photo = image.match(/url\("https?:[^"]+"\)/);
		if (photo)
		{
			put(el, photo[0], own);
			return;
		}
		// the shade laid over a header photo (artist pages): off too; the
		// text gets its own box instead (css)
		if (el.parentElement?.querySelector(
			":scope > [data-testid=\"background-image\"]"))
		{
			put(el, "none", own);
			return;
		}

		/* 4. top-to-bottom, two stops or more, tall enough */
		const ends = colour_gradient_ends(colour_first_gradient(image));
		if (!ends || el.getBoundingClientRect().height < 32)
		{
			put(el, "none", own);
			return;
		}
		const r = colour_ramp(ends[0], ends[1], base);

		/* 5. a positioned element without a ::before of its own can draw the
		   dither from a pseudo-element (two colours + a shared mask); a
		   static one (its pseudo would sit in the wrong box) or one using
		   ::before keeps the inline SVG */
		const has_free_before = cs.position !== "static"
			&& ["none", "normal"]
				.includes(world.computed(el, "::before").content);
		if (!has_free_before)
		{
			put(el, image_of(r), r.bg);
			return;
		}
		const f = { c0: ends[0], c1: ends[1], kind: "", dot: "", bg: "" };
		info.set(el, f);
		el.style.removeProperty("--tui-dimg");
		put2(el, f, r);
	}

	const put_ramp = (el: t_paint_el, top: t_rgba, bot: t_rgba): void =>
	{
		let f = info.get(el);
		if (!f)
		{
			f = { c0: top, c1: bot, kind: "", dot: "", bg: "" };
			info.set(el, f);
			seen.add(el);
		}
		ramps.set(el, { top, bot });
		ramp_set.add(el);
		put2(el, f, { kind: "fade", dot: colour_css(top),
			bg: colour_css(bot) });
	};

	// the fill: an absolute layer of the header carrying Spotify's header
	// colour
	const find_fill = (header: t_paint_el)
		: { el: t_paint_el; colour: t_rgba } | null =>
	{
		const height = header.getBoundingClientRect().height;
		for (const el of header.children)
		{
			const r = el.getBoundingClientRect();
			if (r.width <= 300 || r.height < height * 0.9
				|| world.computed(el).position !== "absolute")
				continue;
			const colour = spotify_fill(el);
			if (colour)
				return { el, colour };
		}
		return null;
	};

	// the band: an absolute dithered layer whose top is the header's bottom
	const find_band = (main: t_paint_el, head: t_paint_el)
		: t_paint_el | null =>
	{
		const bottom = head.getBoundingClientRect().bottom;
		for (const el of main.querySelectorAll("main [data-tui-d2]"))
		{
			if (head.contains(el))
				continue;
			const r = el.getBoundingClientRect();
			if (r.width > 300 && r.height > 60 && r.height < 500
				&& Math.abs(r.top - bottom) <= 3
				&& world.computed(el).position === "absolute")
				return el;
		}
		return null;
	};

	// draw the header and its band; the pieces are added to `now`
	const draw_ramp = (main: t_paint_el, now: Set<t_paint_el>): void =>
	{
		/* 1. the header: the entity header, or on photo pages the shade over
		   the picture (that one stays unshaded) */
		const header = main.querySelector("[data-testid=\"entity-header\"]");
		const photo = main.querySelector("[data-testid=\"background-image\"]");
		let head = header;
		if (!head && photo)
		{
			head = photo.parentElement!
				.querySelector(":scope > [data-tui-dith]");
		}
		if (!head)
			return;

		/* 2. its pieces and colours */
		const head_rect = head.getBoundingClientRect();
		const page = colour_parse(world.computed(main).backgroundColor);
		let fill: ReturnType<typeof find_fill> = null;
		if (header)
			fill = find_fill(header);
		const band = find_band(main, head);
		if (!band)
			return;
		const top = fill?.colour ?? spotify_fill(band)
			?? colour_parse(band.style.getPropertyValue("--background-base"));
		if (top[3] <= 0.9 || page[3] <= 0.9)
			return;

		/* 3. under a photo / overscroll layer: Spotify's own 70 % tint,
		   which is what lies above it */
		if (!fill)
		{
			const tint = colour_over([top[0], top[1], top[2], 0.7], page);
			put_ramp(band, tint, page);
			now.add(band);
			return;
		}

		/* 4. one linear ramp from the header's top to the band's bottom */
		const y0 = head_rect.top;
		const span = Math.max(1, band.getBoundingClientRect().bottom - y0);
		const share = Math.min(1,
			Math.max(0, (head_rect.bottom - y0) / span));
		const at = (i: number): number => top[i] + (page[i] - top[i]) * share;
		const mid: t_rgba = [at(0), at(1), at(2), 1];
		put_ramp(fill.el, top, mid);
		// the page tint reads the fill's colour: Spotify's, not the ramp's
		cur_bg.set(fill.el, top);
		for (const el of header!.children)
		{
			if (el !== fill.el && (el.hasAttribute("data-tui-d2")
				|| el.hasAttribute("data-tui-dith") || ramp_set.has(el))
				&& world.computed(el).position === "absolute")
				put_ramp(el, CLEAR, CLEAR);
		}
		put_ramp(band, mid, page);
		now.add(band);
		now.add(fill.el);
		for (const el of header!.children)
		{
			if (ramp_set.has(el))
				now.add(el);
		}
	};

	function ramp(): void
	{
		const now = new Set<t_paint_el>();

		/* 1. draw what is there */
		world.count("ramp");
		try
		{
			const main = world.main_view();
			if (main)
				draw_ramp(main, now);
		}
		catch
		{
			/* keep what we had */
		}

		/* 2. no longer part of a ramp (new page): back to the plain scan */
		for (const el of [...ramp_set])
		{
			if (now.has(el))
				continue;
			ramp_set.delete(el);
			ramps.delete(el);
			if (el.isConnected)
			{
				seen.delete(el);
				classify(el, true);
			}
		}

		/* 3. what left the page is let go: kept, every page ever shown would
		   stay in memory behind its dithered elements */
		for (const el of [...touched])
		{
			if (el.isConnected)
				continue;
			unput(el);
			seen.delete(el);
		}
		watch.forget();
	}

	// (the images are the old page's colours: each is ~19 kB of text)
	const navigated = (): void =>
	{
		seen = new WeakSet();
		images.clear();
	};

	const dispose = (): void =>
	{
		watch.stop();
		for (const el of [...touched])
			unput(el);
	};

	return {
		classify: (el) => classify(el),
		ramp,
		fill_of: (el) => cur_bg.get(el),
		navigated,
		dispose,
	};
}

// #rrggbb or #rrggbbaa
function hex_rgba(text: string): t_rgba | null
{
	const m = text.trim().match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);

	if (!m)
		return null;
	const at = (i: number): number => parseInt(m[1].slice(i, i + 2), 16);
	let alpha = 1;
	if (m[2])
		alpha = parseInt(m[2], 16) / 255;
	return [at(0), at(2), at(4), alpha];
}

// the colour Spotify gives a header layer: its inline fill, else its
// --background-base
function spotify_fill(el: t_paint_el): t_rgba | null
{
	const inline = colour_parse(el.style.backgroundColor || "");

	if (el.style.backgroundColor && inline[3] > 0.9)
		return inline;
	const base = hex_rgba(el.style.getPropertyValue("--background-base"));
	if (base && base[3] > 0.9)
		return base;
	return null;
}

export function paint_browser_world(count: t_paint_world["count"],
	after_redo: () => void, dot_px: number): t_paint_world
{
	return {
		computed: (el, pseudo) =>
			getComputedStyle(el as unknown as Element, pseudo),
		main_view: () =>
		{
			const main: unknown = document.querySelector("#main-view");
			return main as t_paint_el | null;
		},
		watch_styles: (fn) =>
		{
			const mo = new MutationObserver((records) =>
			{
				const els: unknown = records.map((m) => m.target);
				fn(els as t_paint_el[]);
			});
			return {
				observe: (el) => mo.observe(el as unknown as Node,
					{ attributes: true, attributeFilter: ["style"] }),
				forget: () => void mo.takeRecords(),
				stop: () => mo.disconnect(),
			};
		},
		dot_px,
		count,
		after_redo,
	};
}
