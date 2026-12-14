// sys/shelf: the library lying in a row, as a shelf: its scale, its covers
// sharp at that scale, and the filter and sort bar in its header.
import type { t_breaker, t_handle } from "../breaker/index.ts";
import { images_big_src } from "../../core/images/index.ts";

export type t_shelf_img =
{
	dataset: Record<string, string | undefined>;
	isConnected: boolean;
	getAttribute: (name: string) => string | null;
	setAttribute: (name: string, value: string) => void;
	removeAttribute: (name: string) => void;
};

// the box of Spotify's virtual rows, inside the list's scroller
type t_shelf_rows =
{
	// where it and its scroller really are on the screen
	left: () => number;
	scroller: () => { left: number; top: number };
	// it reports a top of ours; from now on, the one `top` gives
	stood: () => boolean;
	stand: (top: () => number) => void;
	set_waking: (on: boolean) => void;
};

type t_shelf_list =
{
	height_px: () => number;
	scale: () => string;
	set_scale: (v: string) => void;
	images: () => Iterable<t_shelf_img>;
	contains: (target: EventTarget | null) => boolean;
	rows: () => t_shelf_rows | null;
};

type t_shelf_filter =
{
	value: () => string;
	type: (text: string) => void;
};

type t_shelf_lib =
{
	is_row: () => boolean;
	is_mini: () => boolean;
	list: () => t_shelf_list | null;
	has_head: () => boolean;
	mount_bar: () => void;
	filter: () => t_shelf_filter | null;
	open_search: () => boolean;
	sort: () => { label: string; click: () => void } | null;
	minimize: () => void;
};

type t_shelf_bar =
{
	field: EventTarget & { value: string };
	sort_key: EventTarget;
	set_sort_label: (text: string) => void;
	is_typing: () => boolean;
	focus: () => void;
	remove: () => void;
};

export type t_shelf_world =
{
	lib: () => t_shelf_lib | null;
	bar: t_shelf_bar;
	scroll_target: EventTarget;
	clear_scales: () => void;
	clear_stood: () => void;
	on_scrolled: () => void;
};

type t_shelf =
{
	sync: () => void;
	missed: () => number;
	dispose: () => void;
};

// the bar's icons: a magnifier before the field, three lines on the sort key
const BAR_HTML = "<label><b>\u{F0349}</b><input type=\"text\" "
	+ "placeholder=\"filter\" spellcheck=\"false\" "
	+ "aria-label=\"Filter your library\"></label>"
	+ "<button type=\"button\" title=\"sort\"><span></span>"
	+ "<b>\u{2261}</b></button>";

// how tall one shelf row is, in px, before scaling: covers only, or with text
const MINI_ROW_PX = 72;
const ROW_PX = 90;
const MIN_SCALE = 1.7;
// a cover's width in px before scaling
const COVER_PX = 60;
// how long Spotify's filter input may take to appear: looks x gap = 1 s
const FILTER_LOOKS = 10;
const FILTER_LOOK_MS = 100;

// what Spotify gives a picture, and the srcset we left on it at the last sync
type t_original =
{
	srcset: string | null;
	sizes: string | null;
	left: string | null;
};

export function shelf_make(breaker: t_breaker, world: t_shelf_world): t_shelf
{
	const bar = world.bar;
	// the list last scaled: its scrolling moves the handles
	let scaled: t_shelf_list | null = null;
	// each shelf picture's own srcset / sizes (Spotify's, as last seen)
	const originals = new Map<t_shelf_img, t_original>();

	// the pending look for Spotify's filter input, while its search opens
	let wait: t_handle | null = null;
	// texts Spotify never got: no search button, or no input in time
	let missed = 0;

	const look = (looks_left: number, had_focus: boolean): void =>
	{
		wait = breaker.later("filter", () =>
		{
			const filter = world.lib()?.filter();

			/* 1. there: it gets what the field says now; its search took
			   the focus from our field, which gets it back */
			if (filter)
			{
				wait = null;
				filter.type(bar.field.value);
				if (had_focus)
					bar.focus();
				return;
			}
			/* 2. not yet: look again, a bounded number of times */
			if (looks_left > 1)
				look(looks_left - 1, had_focus);
			else
			{
				wait = null;
				missed++;
			}
		}, FILTER_LOOK_MS);
	};

	// Spotify mounts its filter input only in some states: without one, its
	// own search button is pressed first
	const forward = (): void =>
	{
		const lib = world.lib();
		const filter = lib?.filter();

		if (filter)
			filter.type(bar.field.value);
		// a pending look will take the newest text; no text, nothing to open
		if (!lib || filter || wait !== null || !bar.field.value)
			return;
		const had_focus = bar.is_typing();

		if (lib.open_search())
			look(FILTER_LOOKS, had_focus);
		else
			missed++;
	};

	// the field writes into Spotify's own filter input, so React sees a user
	// edit; the key clicks Spotify's sort button, whose menu opens as usual
	breaker.on(bar.field, "input", forward);
	breaker.on(bar.field, "keydown", (e: Event) =>
	{
		if ((e as KeyboardEvent).key !== "Escape" || !bar.field.value)
			return;
		e.stopPropagation();
		bar.field.value = "";
		bar.field.dispatchEvent(new Event("input"));
	});
	breaker.on(bar.sort_key, "click", (e: Event) =>
	{
		e.stopPropagation();
		world.lib()?.sort()?.click();
	});

	// the expanded shelf's header bar, standing in for Spotify's (folded
	// away in the shelf)
	const bar_sync = (): void =>
	{
		const lib = world.lib();

		/* 1. only a row library with covers and text has the bar */
		if (!lib || !lib.is_row() || lib.is_mini() || !lib.has_head())
		{
			bar.remove();
			if (lib?.is_row())
				lib.minimize();
			return;
		}
		/* 2. in place, with Spotify's sort label */
		lib.mount_bar();
		const filter = lib.filter();
		const label = (lib.sort()?.label ?? "").split(",")[0]?.trim();

		bar.set_sort_label(label || "sort");
		/* 3. Spotify's full-library mode takes the window: it cannot lie in
		   a strip, so a row goes back to the sidebar size */
		lib.minimize();
		/* 4. the field shows what Spotify filters by */
		// (not while a text is still on its way there)
		if (filter && wait === null && !bar.is_typing()
			&& bar.field.value !== filter.value())
			bar.field.value = filter.value();
	};

	// `value` as the attribute, null meaning none; written only on a change
	const put = (img: t_shelf_img, name: "srcset" | "sizes",
		value: string | null): void =>
	{
		if (img.getAttribute(name) === value)
			return;
		if (value === null)
			img.removeAttribute(name);
		else
			img.setAttribute(name, value);
	};

	// covers sharp at the shown size: a known thumbnail is swapped for its
	// 640 px file, any other keeps Spotify's own srcset; one with a srcset
	// gets a `sizes` (keyed on the src, as rows are recycled on scroll)
	const cover_sync = (img: t_shelf_img, want: string): void =>
	{
		const src = img.getAttribute("src") ?? "";
		const now = img.getAttribute("srcset");
		let own = originals.get(img);

		/* 1. what Spotify gives it: as first seen, and again when the srcset
		   is no longer the one we left (a recycled row, rendered anew) */
		// (one tagged by an earlier instance is recorded as it stands: what
		// it had before that is not known)
		if (!own)
		{
			own = { srcset: now, sizes: img.getAttribute("sizes"), left: now };
			originals.set(img, own);
		}
		else if (now !== own.left)
			own.srcset = now;
		else if (img.dataset.tuiSrc === src
			&& img.getAttribute("sizes") === want)
			return;
		/* 2. the srcset it should have, and a `sizes` when it has one */
		const big = images_big_src(src);
		let srcset = own.srcset;

		if (big)
			srcset = `${big} 640w`;
		put(img, "srcset", srcset);
		if (srcset !== null)
			put(img, "sizes", want);
		/* 3. our marks */
		if (big)
			img.dataset.tuiOwnSet = "1";
		else
			delete img.dataset.tuiOwnSet;
		img.dataset.tuiSrc = src;
		own.left = srcset;
	};

	// each picture gets back its own srcset / sizes, and loses our marks
	const give_back = (): void =>
	{
		for (const [img, own] of originals)
		{
			// (a srcset Spotify wrote since the last sync is its own already)
			if (img.getAttribute("srcset") === own.left)
				put(img, "srcset", own.srcset);
			put(img, "sizes", own.sizes);
			delete img.dataset.tuiSrc;
			delete img.dataset.tuiOwnSet;
		}
		originals.clear();
	};

	// Spotify's list renders the rows at the place it is scrolled to, which
	// it reads as how far the rows' box is above its scroller's top on the
	// screen. Lying down the box moves along the strip instead, and the list
	// would stay at its first rows: the box reports the top it would have
	// standing upright (decisions/004)
	const stand = (list: t_shelf_list): void =>
	{
		const rows = list.rows();

		if (!rows || rows.stood())
			return;
		rows.stand(() =>
		{
			const at = rows.scroller();
			const k = Number(list.scale()) || 1;

			return at.top + (rows.left() - at.left) / k;
		});
		/* the list looks again only when a hidden end of its rows comes
		   into view: both ends go for a frame, and are back the next (the
		   second frame from here: this one may be drawn already) */
		rows.set_waking(true);
		breaker.next_frame("wake", () =>
		{
			breaker.next_frame("wake", () => rows.set_waking(false));
		});
	};

	const sync = (): void =>
	{
		/* 1. the bar */
		bar_sync();
		/* 2. the scale: only a library lying in a row is a shelf */
		const lib = world.lib();
		const list = lib?.list();

		if (!lib || !list)
			return;
		let k = 0;

		if (lib.is_row() && lib.is_mini())
			k = Math.max(1, list.height_px() / MINI_ROW_PX);
		else if (lib.is_row())
			k = Math.max(MIN_SCALE, list.height_px() / ROW_PX);
		const v = k ? k.toFixed(3) : "";

		if (list.scale() !== v)
			list.set_scale(v);
		/* 3. the covers; rows scrolled away have nothing to give back */
		for (const img of originals.keys())
		{
			if (!img.isConnected)
				originals.delete(img);
		}
		// no longer a shelf: a picture that kept our srcset would go on
		// showing that file when its row is recycled (srcset wins over src)
		if (!k)
		{
			give_back();
			world.clear_stood();
			scaled = null;
			return;
		}
		scaled = list;
		stand(list);
		const want = `${Math.round(COVER_PX * k)}px`;

		for (const img of list.images())
			cover_sync(img, want);
	};

	breaker.on(world.scroll_target, "scroll", (e: Event) =>
	{
		if (scaled?.contains(e.target))
			world.on_scrolled();
	}, true);

	const dispose = (): void =>
	{
		if (wait !== null)
			breaker.cancel(wait);
		wait = null;
		bar.remove();
		world.clear_scales();
		world.clear_stood();
		give_back();
	};

	return { sync, missed: () => missed, dispose };
}

// write an input's value so React sees a user edit
function type_into(input: HTMLInputElement, text: string): void
{
	const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,
		"value");

	value?.set?.call(input, text);
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

// the box of Spotify's virtual rows in the list `c`
function browser_rows(c: HTMLElement): t_shelf_rows | null
{
	const scroller = c.querySelector("[data-overlayscrollbars-viewport]");
	const rows = scroller?.querySelector<HTMLElement>(
		"[role=\"grid\"] > div > [role=\"presentation\"]");

	if (!scroller || !rows)
		return null;
	// an element's box on the screen, whatever the element itself answers
	const real_box = Element.prototype.getBoundingClientRect;

	return {
		left: () => real_box.call(rows).left,
		scroller: () => real_box.call(scroller),
		stood: () => rows.dataset.tuiStood === "1",
		stand: (top) =>
		{
			// (on the node itself, over the prototype's: clear_stood
			// deletes it)
			rows.getBoundingClientRect = (): DOMRect =>
			{
				const own = real_box.call(rows);

				return new DOMRect(own.x, top(), own.width, own.height);
			};
			rows.dataset.tuiStood = "1";
		},
		set_waking: (on) => void rows.toggleAttribute("data-tui-wake", on),
	};
}

// the library's pane as sys/shelf reads it; `bar` is our bar's element
function browser_lib(lib: HTMLElement, bar: HTMLElement): t_shelf_lib
{
	const head = (): Element | null =>
		lib.querySelector(".YourLibraryX > :first-child");

	return {
		// (one sys/strip draws is not a shelf: Spotify's list is out of
		// sight there)
		is_row: () => lib.dataset.tuiOrient === "row"
			&& !lib.hasAttribute("data-tui-strip"),
		is_mini: () => lib.hasAttribute("data-tui-mini"),
		list: () =>
		{
			const c = lib.querySelector<HTMLElement>(
				".YourLibraryX > :nth-child(2)");

			if (!c)
				return null;
			return {
				height_px: () => c.clientHeight,
				scale: () => c.style.getPropertyValue("--tui-shelf-k"),
				set_scale: (v) =>
				{
					if (v)
						c.style.setProperty("--tui-shelf-k", v);
					else
						c.style.removeProperty("--tui-shelf-k");
				},
				images: () => c.querySelectorAll<HTMLImageElement>(
					"[role=\"row\"] img"),
				contains: (t) => t instanceof Element && c.contains(t),
				rows: () => browser_rows(c),
			};
		},
		has_head: () => head() !== null,
		mount_bar: () =>
		{
			const col = head();

			if (col && bar.parentElement !== col)
				col.appendChild(bar);
		},
		filter: () =>
		{
			const input = lib.querySelector<HTMLInputElement>(
				"input[aria-label^=\"Type to filter\"]");

			if (!input)
				return null;
			return {
				value: () => input.value,
				type: (text) => type_into(input, text),
			};
		},
		open_search: () =>
		{
			const b = lib.querySelector<HTMLElement>(
				"button[aria-label=\"Search in Your Library\"]");

			b?.click();
			return b !== null;
		},
		sort: () =>
		{
			const b = lib.querySelector<HTMLElement>(
				"button[aria-label$=\" view\"]");

			if (!b)
				return null;
			return {
				label: b.getAttribute("aria-label") ?? "",
				click: () => b.click(),
			};
		},
		minimize: () => lib.querySelector<HTMLElement>(
			"button[aria-label=\"Minimize Your Library\"]")?.click(),
	};
}

export function shelf_browser_world(host: () => HTMLElement | null,
	on_scrolled: () => void): t_shelf_world
{
	const bar = document.createElement("div");

	bar.className = "tui-libbar";
	bar.innerHTML = BAR_HTML;
	const field = bar.querySelector("input");
	const sort_key = bar.querySelector("button");
	const label = bar.querySelector("span");

	// BAR_HTML has all three
	if (!field || !sort_key || !label)
		throw new Error("sys/shelf: the bar's own markup is broken");
	return {
		lib: () =>
		{
			const lib = host();

			return lib ? browser_lib(lib, bar) : null;
		},
		bar: {
			field,
			sort_key,
			set_sort_label: (text) =>
			{
				if (label.textContent !== text)
					label.textContent = text;
			},
			is_typing: () => document.activeElement === field,
			focus: () => field.focus(),
			remove: () => bar.remove(),
		},
		scroll_target: document,
		clear_scales: () =>
		{
			for (const e of document.querySelectorAll<HTMLElement>(
				"[style*=\"--tui-shelf-k\"]"))
				e.style.removeProperty("--tui-shelf-k");
		},
		clear_stood: () =>
		{
			for (const e of document.querySelectorAll<HTMLElement>(
				"[data-tui-stood], [data-tui-wake]"))
			{
				Reflect.deleteProperty(e, "getBoundingClientRect");
				delete e.dataset.tuiStood;
				e.removeAttribute("data-tui-wake");
			}
		},
		on_scrolled,
	};
}
