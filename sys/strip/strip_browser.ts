// sys/strip browser: the real world of the strip: its elements, Spotify's
// library and player, and where its state is kept.
import type { t_library_card } from "../../core/library/index.ts";
import type { t_strip_view, t_strip_world } from "./strip.ts";

type t_strip_inputs =
{
	// the extension's id: the state is saved as `<id>:strip`
	id: string;
	// the library's pane
	host: () => HTMLElement | null;
	make_button: t_strip_world["button"];
	placed: () => void;
};

// the head's icons: a magnifier before the field, three lines on the sort key
const HEAD_HTML = "<label><b>\u{F0349}</b><input type=\"text\" "
	+ "placeholder=\"filter\" spellcheck=\"false\" "
	+ "aria-label=\"Filter your library\"></label>"
	+ "<button type=\"button\" data-tui-strip-key=\"kind\" "
	+ "title=\"which kind is shown: the next one\"><span></span></button>"
	+ "<button type=\"button\" data-tui-strip-key=\"sort\" "
	+ "title=\"the order: the next one\"><span></span>"
	+ "<b>\u{2261}</b></button>";
// a library larger than this shows its first ones
const LOAD_LIMIT = 2000;
// Spotify's event names
const LIBRARY_CHANGED = "update";
const PLAYER_CHANGED = ["songchange", "onplaypause"];
// a wheel turned again within this long goes on from where the last turn
// was heading, not from where the glide has got to
const AIM_MS = 400;

// a card's element, empty: `fill` gives it its item
function card_make(): HTMLElement
{
	const el = document.createElement("div");
	const img = document.createElement("img");

	el.className = "tui-card";
	el.setAttribute("role", "button");
	el.tabIndex = 0;
	img.alt = "";
	img.loading = "lazy";
	img.decoding = "async";
	img.draggable = false;
	el.append(img, document.createElement("b"),
		document.createElement("span"), document.createElement("i"));
	return el;
}

// the card's item onto its element; names are Spotify's text, never markup
function fill(el: HTMLElement, card: t_library_card, key: string): void
{
	const [img, initials, name, line] = el.children;

	el.dataset.tuiUri = card.uri;
	el.dataset.tuiCard = key;
	el.title = `${card.name}\n${card.line}`;
	/* 1. the picture, as Spotify names it (300 px) */
	if (card.image)
		img.setAttribute("src", card.image);
	else
		img.removeAttribute("src");
	img.toggleAttribute("hidden", !card.image);
	/* 2. without one: the name's first letters */
	initials.textContent = card.image ? "" : card.name.slice(0, 2);
	name.textContent = card.name;
	line.textContent = card.line;
}

function view_make(el: HTMLElement): t_strip_view
{
	const head = document.createElement("div");
	const row = document.createElement("div");

	head.className = "tui-strip-head";
	head.innerHTML = HEAD_HTML;
	row.className = "tui-strip-row";
	el.append(head, row);
	const field = head.querySelector("input");
	const [kind_label, sort_label] = head.querySelectorAll("span");

	// HEAD_HTML has all three
	if (!field || !kind_label || !sort_label)
		throw new Error("sys/strip: the head's own markup is broken");
	// each item's element, kept while its card is shown
	const made = new Map<string, HTMLElement>();
	// where the last wheel turn was heading, and when
	let aim = 0;
	let aimed_ms = -AIM_MS;

	return {
		target: el,
		field,
		hit: (e) =>
		{
			if (!(e.target instanceof Element))
				return null;
			const key = e.target.closest<HTMLElement>(
				"[data-tui-strip-key]")?.dataset.tuiStripKey;
			const uri = e.target.closest<HTMLElement>(".tui-card")
				?.dataset.tuiUri;

			if (key === "kind" || key === "sort")
				return { what: key };
			return uri ? { what: "card", uri } : null;
		},
		show: (cards) =>
		{
			/* 1. every card's element, made or filled only when new or
			   changed */
			const next = cards.map((card) =>
			{
				const key = [card.name, card.line, card.image].join("\n");
				const card_el = made.get(card.uri) ?? card_make();

				if (card_el.dataset.tuiCard !== key)
					fill(card_el, card, key);
				made.set(card.uri, card_el);
				return card_el;
			});
			/* 2. in the row in that order, moving only those out of place */
			let at = row.firstElementChild;

			for (const card_el of next)
			{
				if (card_el === at)
					at = at.nextElementSibling;
				else
					row.insertBefore(card_el, at);
			}
			while (at)
			{
				const gone = at;

				at = at.nextElementSibling;
				gone.remove();
			}
			/* 3. forget the ones no longer shown */
			const kept = new Set(cards.map((card) => card.uri));

			for (const uri of [...made.keys()])
			{
				if (!kept.has(uri))
					made.delete(uri);
			}
		},
		set_playing: (uri, is_paused) =>
		{
			const now = made.get(uri);
			const value = is_paused ? "paused" : "on";

			for (const was of row.querySelectorAll("[data-tui-now]"))
			{
				if (was !== now)
					was.removeAttribute("data-tui-now");
			}
			if (now && now.getAttribute("data-tui-now") !== value)
				now.setAttribute("data-tui-now", value);
		},
		set_keys: (kind, sort) =>
		{
			kind_label.textContent = kind;
			sort_label.textContent = sort;
		},
		scroll_by: (px) =>
		{
			const now_ms = performance.now();
			const from = now_ms - aimed_ms < AIM_MS ? aim : row.scrollLeft;

			aim = Math.max(0, Math.min(row.scrollWidth - row.clientWidth,
				from + px));
			aimed_ms = now_ms;
			row.scrollTo({ left: aim, behavior: "smooth" });
		},
		scroll_home: () =>
		{
			aimed_ms = -AIM_MS;
			row.scrollTo({ left: 0, behavior: "instant" });
		},
	};
}

export function strip_browser_world(inputs: t_strip_inputs): t_strip_world
{
	const el = document.createElement("div");
	const state_name = `${inputs.id}:strip`;

	el.className = "tui-strip";
	return {
		pane: () =>
		{
			const pane = inputs.host();

			if (!pane)
				return null;
			return { is_row: () => pane.dataset.tuiOrient === "row" };
		},
		mount: (on) =>
		{
			const pane = on ? inputs.host() : null;

			/* 1. off any pane it is not to be in */
			for (const was of document.querySelectorAll("[data-tui-strip]"))
			{
				if (was !== pane)
					was.removeAttribute("data-tui-strip");
			}
			if (!pane)
			{
				el.remove();
				return;
			}
			/* 2. into the pane, beside Spotify's own list */
			if (el.parentElement !== pane)
				pane.appendChild(el);
			if (!pane.hasAttribute("data-tui-strip"))
				pane.setAttribute("data-tui-strip", "");
		},
		view: view_make(el),
		load: async () =>
		{
			const library = Spicetify.Platform.LibraryAPI;

			if (!library)
				throw new Error("sys/strip: Spotify has no LibraryAPI");
			return library.getContents({ limit: LOAD_LIMIT, offset: 0 });
		},
		on_changed: (fn) =>
		{
			const events = Spicetify.Platform.LibraryAPI?.getEvents();

			events?.addListener(LIBRARY_CHANGED, fn);
			return () => void events?.removeListener(LIBRARY_CHANGED, fn);
		},
		on_playing: (fn) =>
		{
			for (const type of PLAYER_CHANGED)
				Spicetify.Player.addEventListener(type, fn);
			return () =>
			{
				for (const type of PLAYER_CHANGED)
					Spicetify.Player.removeEventListener(type, fn);
			};
		},
		playing: () => ({
			uri: Spicetify.Player.data?.context?.uri ?? "",
			is_paused: Spicetify.Player.data?.isPaused ?? true,
		}),
		open: (path) => Spicetify.Platform.History?.push?.(path),
		play: (uri) => void Spicetify.Player.playUri(uri),
		toggle_play: () => Spicetify.Player.togglePlay(),
		load_state: () => localStorage.getItem(state_name),
		save_state: (text) => localStorage.setItem(state_name, text),
		button: inputs.make_button,
		placed: inputs.placed,
	};
}
