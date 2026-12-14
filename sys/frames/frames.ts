// sys/frames: each pane's [n] title and status in its border, the top bar's
// dither band, and the page tint they follow.
import {
	colour_parse, colour_over, colour_css,
} from "../../core/colour/index.ts";
import type { t_rgba } from "../../core/colour/index.ts";
import { SHEET_TINTED } from "../../core/sheet/index.ts";
import type { t_breaker } from "../breaker/index.ts";
import type { t_dissolver, t_dissolve_el } from "../dissolve/index.ts";

type t_frames_box =
{
	is_connected: () => boolean;
	set_title: (html: string) => void;
	set_foot: (text: string) => void;
	remove: () => void;
};

export type t_frames_host =
{
	// a new frame in this element, which gets the pane's number
	add_frame: (n: number, is_status_on_top: boolean) => t_frames_box;
	// takes the number off; with `n`, only if it is still that one
	untag: (n?: number) => void;
};

export type t_frames_pane =
{
	n: number;
	top?: boolean;
	optional?: boolean;
	host: () => t_frames_host | null;
	title: () => string;
	foot: () => string;
};

export type t_frames_tinted =
{
	// its fill as inline style, paint or computed style has it
	fill: () => string | number[];
	is_in_page: () => boolean;
};

type t_frames_main =
{
	header: () => t_frames_tinted | null;
	// the elements big enough to be the page's coloured band
	candidates: () => Iterable<t_frames_tinted>;
	background: () => string;
	mark_photo: () => void;
	// writes only on a change; null takes it off
	set_var: (name: string, value: string | null) => void;
	clear: () => void;
};

export type t_frames_title =
{
	el: t_dissolve_el;
	is_shown: () => boolean;
};

export type t_frames_bar =
{
	el: t_dissolve_el;
	base_colour: () => string;
	opacity: () => number;
	is_solid: () => boolean;
	set_solid: (on: boolean) => void;
	set_colour: (value: string) => void;
	stop_leaving: () => void;
	clear: () => void;
};

type t_frames_watch =
{
	follow: (bar: t_frames_bar, title: t_frames_title | null) => void;
	stop: () => void;
};

export type t_frames_world =
{
	panes: readonly t_frames_pane[];
	check_layout: () => void;
	// after each frame pass: the panes are tagged as they should be
	framed: () => void;
	count: (key: "bar" | "tintScans") => void;
	now_ms: () => number;
	main: () => t_frames_main | null;
	// one value per element, so a new bar is told from the old one
	bar: () => t_frames_bar | null;
	title: () => t_frames_title | null;
	watch_bar: (fn: () => void) => t_frames_watch;
	scroll_target: EventTarget;
};

type t_frames =
{
	frame_all: () => void;
	foot_soon: () => void;
	top_bar: () => void;
	navigated: () => void;
	dispose: () => void;
};

type t_frames_inputs =
{
	// the extension's id: the tint's stylesheet is `<id>-tint`
	id: string;
	grid: () => Element | null | undefined;
	hud_el: () => HTMLElement;
	// the expanded now-playing view while it is up (layout's)
	npv: () => HTMLElement | null;
	fill_of: (el: HTMLElement) => string | number[] | undefined;
	check_layout: () => void;
	framed: () => void;
	count: (key: "bar" | "tintScans") => void;
};

// Spotify's .main-topBar-overlay, folded into the band's colour
const BAR_SHADE: t_rgba = [0, 0, 0, 0.6];
// a search for the page's coloured element that found none waits this long
const TINT_RETRY_MS = 2000;

type t_framed =
{
	host: t_frames_host;
	box: t_frames_box;
	title: string;
	foot: string;
};

export function frames_make(breaker: t_breaker, world: t_frames_world,
	dissolver: t_dissolver): t_frames
{
	const framed = new Map<t_frames_pane, t_framed>();
	let foot_frame = 0;
	let bar_frame = 0;
	let bar_key = "";
	let bar_el: t_frames_bar | null = null;
	let title_el: t_frames_title | null = null;
	let was_showing: boolean | null = null;
	let tint_el: t_frames_tinted | null = null;
	let tint_miss_at = -1e9;

	// Spicetify.Player.* throws until the player state has loaded (just after
	// Spotify starts): one pane's text failing must not take down the rest
	// (an uncaught throw here once killed the init before the HUD connected)
	const safe = (text: () => string): string =>
	{
		try
		{
			return text() ?? "";
		}
		catch
		{
			return "";
		}
	};

	const frame_all = (): void =>
	{
		world.check_layout();
		for (const d of world.panes)
		{
			const host = d.host();
			let fr = framed.get(d);
			if (!host)
			{
				if (d.optional && fr)
				{
					fr.box.remove();
					fr.host.untag(d.n);
					framed.delete(d);
				}
				continue;
			}
			if (!fr || fr.host !== host || !fr.box.is_connected())
			{
				fr?.box.remove();
				const box = host.add_frame(d.n, !!d.top);
				fr = { host, box, title: "", foot: "" };
				framed.set(d, fr);
			}
			const title = `[${d.n}] ${safe(d.title)}`;
			const foot = safe(d.foot);
			if (title !== fr.title)
			{
				fr.title = title;
				fr.box.set_title(title);
			}
			if (foot !== fr.foot)
			{
				fr.foot = foot;
				fr.box.set_foot(foot);
			}
		}
		world.framed();
	};

	// the colour of an element, when opaque enough to be the page's
	const solid_fill = (e: t_frames_tinted): t_rgba | null =>
	{
		const c = colour_parse(e.fill());
		if (c[3] > 0.9)
			return c;
		return null;
	};

	// the page's colour as Spotify shows it, or null: the entity header's
	// fill, on Home the top band's inline colour. The element is remembered,
	// so a recolour reads one value instead of rescanning and measuring
	const page_tint = (main: t_frames_main,
		bar: t_frames_bar | null): t_rgba | null =>
	{
		const head = main.header();
		let c: t_rgba | null = null;
		if (head)
		{
			tint_el = head;
			c = solid_fill(head);
		}
		else if (tint_el?.is_in_page())
			c = solid_fill(tint_el);
		else if (world.now_ms() - tint_miss_at > TINT_RETRY_MS)
		{
			world.count("tintScans");
			tint_el = null;
			for (const e of main.candidates())
			{
				c = solid_fill(e);
				if (!c)
					continue;
				tint_el = e;
				break;
			}
			if (!tint_el)
				tint_miss_at = world.now_ms();
		}
		if (c)
			return c;
		const hex = bar?.base_colour().match(/^#([0-9a-f]{6})/i)?.[1];
		if (!hex)
			return null;
		const part = (i: number): number => parseInt(hex.slice(i, i + 2), 16);
		return [part(0), part(2), part(4), 1];
	};

	// Spotify flips the bar's attributes in its own frames: follow them, but
	// never synchronously (our own writes could re-trigger it): one frame
	// later, one run per frame
	const bar_soon = (): void =>
	{
		if (!bar_frame)
		{
			bar_frame = breaker.next_frame("barSoon", () =>
			{
				bar_frame = 0;
				top_bar();
			});
		}
	};
	const watch = world.watch_bar(breaker.guard("barMo", bar_soon));

	// the sticky header: Spotify fades its background in long before it shows
	// the title, an empty band over a dithered page. So the band is there
	// exactly when the title is; pages without one keep Spotify's own fade,
	// snapped to on / off
	const top_bar = (): void =>
	{
		world.count("bar");
		const bar = world.bar();
		const main = world.main();
		let tint: t_rgba | null = null;
		if (main)
			tint = page_tint(main, bar);
		let band: string | null = null;
		if (tint)
			band = colour_css(colour_over(BAR_SHADE, tint));
		if (main)
		{
			main.mark_photo();
			main.set_var("--tui-page-dark", band);
		}
		// a bar is inside the main view, so one implies the other
		if (!bar || !main)
			return;
		const title = world.title();
		if (bar !== bar_el || title !== title_el)
		{
			watch.follow(bar, title);
			bar_el = bar;
			title_el = title;
			bar_key = "";
			was_showing = null; // a new page's bar just is, no dissolve
		}
		let showing = bar.opacity() >= 0.5;
		if (title)
			showing = title.is_shown();
		const colour = band ?? colour_css(
			colour_over(BAR_SHADE, colour_parse(main.background())));
		const key = `${colour}|${showing}`;
		if (key === bar_key && bar.is_solid() === showing)
			return;
		// the bar changing state 40 times a second is a loop, whatever the
		// cause
		if (breaker.runaway("barFlip", 40))
			return;
		bar_key = key;
		bar.set_colour(colour);
		// the band and its title appear / vanish together: dissolve both
		if (was_showing !== null && showing !== was_showing)
		{
			if (showing)
			{
				bar.stop_leaving();
				dissolver.play(bar.el, "in");
				dissolver.play(title?.el, "in");
			}
			else
			{
				dissolver.play(bar.el, "out", { extra: ["tui-leaving"] });
				dissolver.play(title?.el, "out");
			}
		}
		was_showing = showing;
		bar.set_solid(showing);
	};

	const foot_soon = (): void =>
	{
		if (!foot_frame)
		{
			foot_frame = breaker.next_frame("footer", () =>
			{
				foot_frame = 0;
				frame_all();
				top_bar();
			});
		}
	};
	breaker.on(world.scroll_target, "scroll", foot_soon,
		{ capture: true, passive: true });

	const navigated = (): void =>
	{
		tint_el = null;
		tint_miss_at = -1e9;
	};

	const dispose = (): void =>
	{
		watch.stop();
		bar_el?.clear();
		title_el?.el.classList.remove("tui-in", "tui-out");
		for (const fr of framed.values())
		{
			fr.box.remove();
			fr.host.untag();
		}
		world.main()?.clear();
	};

	return { frame_all, foot_soon, top_bar, navigated, dispose };
}

// one value per element: frames_make tells hosts and bars apart by identity
function frames_cached<E extends Element, V>(make: (el: E) => V)
	: (el: E | null | undefined) => V | null
{
	const values = new WeakMap<E, V>();
	return (el) =>
	{
		if (!el)
			return null;
		const value = values.get(el) ?? make(el);
		values.set(el, value);
		return value;
	};
}

const frames_find = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);

const frames_escape = (text: string): string => text.replace(/[&<>"]/g,
	(c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[c]!);

const frames_mmss = (ms: number): string =>
{
	const s = Math.max(0, Math.round(ms / 1000));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const frames_path = (): string | undefined =>
	Spicetify.Platform.History?.location?.pathname;

function frames_browser_host(el: HTMLElement): t_frames_host
{
	return {
		add_frame: (n, is_status_on_top) =>
		{
			const frame = document.createElement("div");
			frame.className = "tui-frame";
			if (is_status_on_top)
				frame.className = "tui-frame top-status";
			frame.innerHTML = "<span class=\"t\"></span>"
				+ "<span class=\"f\"></span>";
			el.dataset.tuiPane = String(n);
			el.appendChild(frame);
			const [title, foot] = frame.children;
			return {
				is_connected: () => frame.isConnected,
				set_title: (html) =>
				{
					title!.innerHTML = html;
				},
				set_foot: (text) =>
				{
					foot!.textContent = text;
				},
				remove: () => frame.remove(),
			};
		},
		untag: (n) =>
		{
			if (n === undefined || el.dataset.tuiPane === String(n))
				delete el.dataset.tuiPane;
		},
	};
}

function frames_main_title(): string
{
	const path = frames_path() ?? "/";
	let kind = "home";
	if (path !== "/")
		kind = path.split("/").filter(Boolean)[0] ?? "home";
	// (a title is written as HTML: Spotify's text goes in escaped)
	if (!["playlist", "album", "artist", "show", "episode"].includes(kind))
		return frames_escape(kind);
	const heading = frames_find("#main-view [data-testid=\"entityTitle\"], "
		+ "#main-view [data-testid=\"adaptiveEntityTitle\"], #main-view h1");
	const name = (heading?.textContent ?? "").trim().toLowerCase();
	if (!name)
		return kind;
	return `${kind} <b>${frames_escape(name)}</b>`;
}

// where the page is scrolled to: all, top, bot or a percentage
function frames_scroll_position(): string
{
	const s = frames_find("#main-view [data-overlayscrollbars-viewport]")
		?? frames_find(".main-view-container__scroll-node");
	if (!s)
		return "all";
	const max = s.scrollHeight - s.clientHeight;
	if (max <= 4)
		return "all";
	if (s.scrollTop <= 2)
		return "top";
	if (s.scrollTop >= max - 2)
		return "bot";
	return `${Math.round((s.scrollTop / max) * 100)}%`;
}

function frames_main_foot(): string
{
	const g = frames_find("#main-view [role=\"grid\"][aria-rowcount]");
	let rows = 0;
	if (g)
		rows = Math.max(0, Number(g.getAttribute("aria-rowcount")) - 1);
	const position = frames_scroll_position();
	if (!rows)
		return position;
	let unit = "rows";
	if (/^\/(album|playlist|collection)/.test(frames_path() ?? ""))
		unit = "tracks";
	return `${rows} ${unit} · ${position}`;
}

function frames_player_foot(): string
{
	const player = Spicetify.Player;
	const repeat = ["off", "ctx", "one"][player.getRepeat()] ?? "off";
	const volume = Math.round((player.getVolume() ?? 0) * 100);
	let shuffle = "off";
	if (player.getShuffle())
		shuffle = "on";
	return `vol ${volume} · shuf ${shuffle} · rep ${repeat}`;
}

function frames_lyrics(inputs: t_frames_inputs): HTMLElement | null
{
	const g = inputs.grid();
	if (!g)
		return null;
	for (const e of g.children)
	{
		if (e.id !== "lyrics-cinema" || !e.childElementCount)
			continue;
		const r = e.getBoundingClientRect();
		const is_big = r.width > 100 && r.height > 100;
		if (is_big && getComputedStyle(e).visibility !== "hidden")
			return e as HTMLElement;
	}
	return null;
}

// the five panes, and the takeovers, which get a pane's frame too (numbered
// by the cell they take) while they show something
function frames_browser_panes(inputs: t_frames_inputs): t_frames_pane[]
{
	const host = frames_cached(frames_browser_host);
	const at = (selector: string) => () => host(frames_find(selector));
	const right_title = (): string =>
	{
		const aside = frames_find(
			"aside[aria-label]:not([aria-label=\"Now playing bar\"])");
		const label = aside?.getAttribute("aria-label") ?? "now playing";
		return frames_escape(label.replace(/ view$/i, "").toLowerCase());
	};
	const npv_title = (): string =>
	{
		const album = frames_find("[data-testid=\"now-playing-widget-v2\"] "
			+ "a[href^=\"/album/\"]");
		const name = (album?.textContent ?? "").trim().toLowerCase();
		return `now playing <b>${frames_escape(name)}</b>`;
	};
	return [
		{ n: 1, host: at("#Desktop_LeftSidebar_Id"), title: () => "lib",
			foot: () => frames_find("#Desktop_LeftSidebar_Id "
				+ "[role=\"grid\"][aria-rowcount]")
				?.getAttribute("aria-rowcount") ?? "" },
		{ n: 2, host: at("#main-view"), title: frames_main_title,
			foot: frames_main_foot },
		{ n: 3, title: right_title,
			host: () => host(
				frames_find(".Root__right-sidebar-peek")?.parentElement),
			foot: () =>
			{
				const d = Spicetify.Player.getDuration();
				if (!(d > 0))
					return "";
				const p = Spicetify.Player.getProgress();
				return `${frames_mmss(p)}/${frames_mmss(d)}`;
			} },
		{ n: 4, top: true, host: () => host(inputs.hud_el()),
			title: () => "audio-hud", foot: () => "^⌥H hide" },
		{ n: 5, top: true, title: () => "player", foot: frames_player_foot,
			host: () =>
			{
				const bar = frames_find("[data-testid=\"now-playing-bar\"]");
				return host(bar?.closest<HTMLElement>(".Root > div > div")
					?? bar?.parentElement);
			} },
		// (its status on top, by its shrink key: under it the staged HUD has
		// its own in the same corner, one gap away)
		{ n: 3, optional: true, top: true, host: () => host(inputs.npv()),
			title: npv_title, foot: () => "⤡ to shrink" },
		{ n: 2, optional: true, host: () => host(frames_lyrics(inputs)),
			title: () => "lyrics", foot: () => "" },
	];
}

function frames_browser_main(inputs: t_frames_inputs)
	: (el: HTMLElement | null) => t_frames_main | null
{
	const tinted = frames_cached((e: HTMLElement): t_frames_tinted => ({
		fill: () => e.style.backgroundColor || inputs.fill_of(e)
			|| getComputedStyle(e).backgroundColor,
		is_in_page: () => e.isConnected
			&& !!frames_find("#main-view")?.contains(e),
	}));
	const tint = frames_tint_sheet(`${inputs.id}-tint`);

	return frames_cached((mv: HTMLElement): t_frames_main => ({
		header: () => tinted(mv.querySelector<HTMLElement>(
			"[data-testid=\"entity-header\"] > div")),
		candidates: function* ()
		{
			const all = mv.querySelectorAll<HTMLElement>(
				"main [style*=\"background-color\"]");
			for (const e of all)
			{
				const r = e.getBoundingClientRect();
				if (r.height > 100 && r.width > 300)
					yield tinted(e)!;
			}
		},
		background: () => getComputedStyle(mv).backgroundColor,
		// (a :has() in the stylesheet would re-evaluate on every DOM change
		// under the page; this attribute is the same test)
		mark_photo: () => void mv.toggleAttribute("data-tui-photo",
			!!mv.querySelector("[data-testid=\"background-image\"]")),
		set_var: (name, value) => tint.set(name, value),
		clear: () =>
		{
			tint.remove();
			mv.removeAttribute("data-tui-photo");
		},
	}));
}

// the page's variables, in a stylesheet of their own: one rule on the
// elements that draw the tint (core/sheet's SHEET_TINTED). Set on the main
// view instead, a variable is inherited by every element of the page, and
// each change (two for a hover on Home) restyles them all, which the
// scrollers' own measuring then waits for
function frames_tint_sheet(id: string)
{
	const values = new Map<string, string>();
	const sheet = (): HTMLStyleElement =>
	{
		const old = document.getElementById(id);

		if (old instanceof HTMLStyleElement)
			return old;
		const made = document.createElement("style");

		made.id = id;
		document.head.appendChild(made);
		return made;
	};
	const write = (): void =>
	{
		const body = [...values].map(([k, v]) => `${k}: ${v};`).join(" ");

		sheet().textContent = `${SHEET_TINTED} { ${body} }`;
	};

	return {
		// writes only on a change
		set: (name: string, value: string | null): void =>
		{
			if ((values.get(name) ?? null) === value)
				return;
			if (value === null)
				values.delete(name);
			else
				values.set(name, value);
			write();
		},
		remove: (): void =>
		{
			values.clear();
			document.getElementById(id)?.remove();
		},
	};
}

type t_browser_bar = t_frames_bar & { el: HTMLElement };
type t_browser_title = t_frames_title & { el: HTMLElement };

function frames_browser_bar(el: HTMLElement): t_browser_bar
{
	return {
		el,
		base_colour: () => getComputedStyle(el)
			.getPropertyValue("--background-base").trim(),
		opacity: () => Number(el.style.opacity || 0),
		is_solid: () => el.classList.contains("tui-solid"),
		set_solid: (on) => void el.classList.toggle("tui-solid", on),
		set_colour: (value) =>
		{
			if (el.style.getPropertyValue("--tui-bar-c") !== value)
				el.style.setProperty("--tui-bar-c", value);
		},
		stop_leaving: () => el.classList.remove("tui-leaving"),
		clear: () =>
		{
			el.classList.remove("tui-solid", "tui-leaving", "tui-in",
				"tui-out");
			el.style.removeProperty("--tui-bar-c");
		},
	};
}

// Spotify shows the title by adding a hashed class of its own: "any class that
// is neither a stable main-* one nor ours". Never our computed styles: the
// dissolve keeps the title visible while it goes out
function frames_browser_title(el: HTMLElement): t_browser_title
{
	return {
		el,
		is_shown: () => [...el.classList].some(
			(c) => !c.startsWith("tui-") && !c.startsWith("main-")),
	};
}

export function frames_browser_world(inputs: t_frames_inputs): t_frames_world
{
	const bar = frames_cached(frames_browser_bar);
	const title = frames_cached(frames_browser_title);
	const main = frames_browser_main(inputs);
	return {
		panes: frames_browser_panes(inputs),
		check_layout: inputs.check_layout,
		framed: inputs.framed,
		count: inputs.count,
		now_ms: () => performance.now(),
		main: () => main(frames_find("#main-view")),
		bar: () => bar(frames_find("#main-view .main-topBar-background")),
		title: () => title(
			frames_find("#main-view [data-testid=\"topbar-content\"]")),
		watch_bar: (fn) =>
		{
			const mo = new MutationObserver(fn);
			return {
				// (React rewrites className on re-render, dropping .tui-solid)
				follow: (b, t) =>
				{
					mo.disconnect();
					mo.observe((b as t_browser_bar).el, { attributes: true,
						attributeFilter: ["style", "class"] });
					if (t)
					{
						mo.observe((t as t_browser_title).el, {
							attributes: true, attributeFilter: ["class"] });
					}
				},
				stop: () => mo.disconnect(),
			};
		},
		scroll_target: document,
	};
}
