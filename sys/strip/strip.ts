// sys/strip: the library lying in a row, drawn by us from Spotify's library
// data: a strip of cards, a filter field, a kind key and a sort key. Spotify's
// own list is out of sight meanwhile, and back when this is switched off.
import type { t_breaker, t_handle } from "../breaker/index.ts";
import {
	LIBRARY_KINDS, LIBRARY_SORTS, library_items, library_cards,
	library_after, library_is_playing,
} from "../../core/library/index.ts";
import type {
	t_library_item, t_library_card,
} from "../../core/library/index.ts";

export type t_strip_hit =
	{ what: "card"; uri: string } | { what: "kind" } | { what: "sort" };

export type t_strip_view =
{
	target: EventTarget;
	field: EventTarget & { value: string };
	hit: (event: Event) => t_strip_hit | null;
	show: (cards: readonly t_library_card[]) => void;
	// the card of what plays ("": none)
	set_playing: (uri: string, is_paused: boolean) => void;
	set_keys: (kind: string, sort: string) => void;
	scroll_by: (px: number) => void;
	scroll_home: () => void;
};

type t_strip_button =
{
	set_active: (on: boolean) => void;
	remove: () => void;
};

export type t_strip_world =
{
	pane: () => { is_row: () => boolean } | null;
	// the strip into the pane and the pane marked, or both off
	mount: (on: boolean) => void;
	view: t_strip_view;
	load: () => Promise<unknown>;
	// each returns its undo
	on_changed: (fn: () => void) => () => void;
	on_playing: (fn: () => void) => () => void;
	playing: () => { uri: string; is_paused: boolean };
	open: (path: string) => void;
	play: (uri: string) => void;
	toggle_play: () => void;
	load_state: () => string | null;
	save_state: (text: string) => void;
	button: (on_click: () => void, active: boolean) => t_strip_button;
	placed: () => void;
};

type t_strip =
{
	sync: () => void;
	is_up: () => boolean;
	failed: () => number;
	dispose: () => void;
};

type t_state = { on: boolean; kind: string; sort: string };

// a burst of changes (a playlist saved, a sync from another device) is one
// load, this long after its last
const RELOAD_MS = 300;

export function strip_make(breaker: t_breaker, world: t_strip_world): t_strip
{
	const view = world.view;
	const state = saved_state(world.load_state());
	let text = "";
	let items: t_library_item[] = [];
	let cards: t_library_card[] = [];
	let up = false;
	// the context last seen playing: another one moves the recents
	let context = "";
	// counts the loads asked: an answer to an older one is dropped
	let asked = 0;
	let wait: t_handle | null = null;
	let failed = 0;

	const mark = (): void =>
	{
		const now = world.playing();
		const card = cards.find((c) => library_is_playing(c.uri, now.uri));

		view.set_playing(card?.uri ?? "", now.is_paused);
	};

	const draw = (): void =>
	{
		cards = library_cards(items,
			{ kind: state.kind, sort: state.sort, text });
		view.show(cards);
		mark();
	};

	const load = (): void =>
	{
		const mine = ++asked;
		const take = breaker.guard("strip-load", (raw: unknown) =>
		{
			if (mine !== asked || !up)
				return;
			items = library_items(raw);
			draw();
		});

		void world.load().then(take, () => void failed++);
	};

	const end_wait = (): void =>
	{
		if (wait !== null)
			breaker.cancel(wait);
		wait = null;
	};

	const reload_soon = (): void =>
	{
		if (!up)
			return;
		end_wait();
		wait = breaker.later("strip-reload", () =>
		{
			wait = null;
			load();
		}, RELOAD_MS);
	};

	const label_keys = (): void => view.set_keys(
		label_of(LIBRARY_KINDS, state.kind),
		label_of(LIBRARY_SORTS, state.sort));

	const sync = (): void =>
	{
		const want = state.on && (world.pane()?.is_row() ?? false);

		/* 1. on the page or off it, whatever React did to the pane */
		world.mount(want);
		if (want === up)
			return;
		up = want;
		/* 2. down: nothing pending, and an answer on its way is dropped */
		if (!up)
		{
			end_wait();
			asked++;
			return;
		}
		/* 3. up: what was read last at once, then what Spotify has now */
		context = world.playing().uri;
		label_keys();
		if (items.length)
			draw();
		load();
	};

	const save = (): void => world.save_state(JSON.stringify(state));

	const button = world.button(() =>
	{
		state.on = !state.on;
		save();
		button.set_active(state.on);
		world.placed();
	}, state.on);

	const open = (hit: t_strip_hit | null): void =>
	{
		if (hit?.what !== "card")
			return;
		const path = cards.find((c) => c.uri === hit.uri)?.path;

		if (path)
			world.open(path);
	};

	/* the field narrows what was read: nothing is asked of Spotify */
	breaker.on(view.field, "input", () =>
	{
		text = view.field.value;
		draw();
		view.scroll_home();
	});
	breaker.on(view.field, "keydown", (e: Event) =>
	{
		if ((e as KeyboardEvent).key !== "Escape" || !view.field.value)
			return;
		e.stopPropagation();
		view.field.value = "";
		view.field.dispatchEvent(new Event("input"));
	});
	/* the cards and the two keys */
	breaker.on(view.target, "click", (e: Event) =>
	{
		const hit = view.hit(e);

		if (!hit || hit.what === "card")
		{
			open(hit);
			return;
		}
		if (hit.what === "kind")
			state.kind = library_after(LIBRARY_KINDS, state.kind);
		else
			state.sort = library_after(LIBRARY_SORTS, state.sort);
		save();
		label_keys();
		draw();
		view.scroll_home();
	});
	breaker.on(view.target, "keydown", (e: Event) =>
	{
		if ((e as KeyboardEvent).key === "Enter")
			open(view.hit(e));
	});
	breaker.on(view.target, "dblclick", (e: Event) =>
	{
		const hit = view.hit(e);

		if (hit?.what !== "card")
			return;
		if (library_is_playing(hit.uri, world.playing().uri))
			world.toggle_play();
		else
			world.play(hit.uri);
	});
	/* a mouse wheel turns up and down: the strip runs sideways */
	breaker.on(view.target, "wheel", (e: Event) =>
	{
		const wheel = e as WheelEvent;

		if (Math.abs(wheel.deltaY) > Math.abs(wheel.deltaX))
			view.scroll_by(wheel.deltaY);
	}, { passive: true });

	const undo_changed = world.on_changed(
		breaker.guard("strip-changed", reload_soon));
	const undo_playing = world.on_playing(breaker.guard("strip-playing", () =>
	{
		if (!up)
			return;
		const now = world.playing().uri;

		mark();
		if (now === context)
			return;
		context = now;
		reload_soon();
	}));

	const dispose = (): void =>
	{
		undo_changed();
		undo_playing();
		end_wait();
		asked++;
		up = false;
		world.mount(false);
		button.remove();
	};

	return { sync, is_up: () => up, failed: () => failed, dispose };
}

const label_of = (rows: readonly { id: string; label: string }[],
	id: string): string => rows.find((row) => row.id === id)?.label ?? "";

// the saved switch, kind and sort, checked where they come in (CODE-6):
// anything else is the default (off, the first kind, the first sort)
function saved_state(text: string | null): t_state
{
	const state: t_state =
		{ on: false, kind: LIBRARY_KINDS[0].id, sort: LIBRARY_SORTS[0].id };
	let saved: unknown = null;

	try
	{
		saved = JSON.parse(text ?? "null");
	}
	catch
	{
		/* not JSON: the default */
	}
	if (typeof saved !== "object" || saved === null)
		return state;
	const { on, kind, sort } = saved as Record<string, unknown>;

	state.on = on === true;
	if (LIBRARY_KINDS.some((row) => row.id === kind))
		state.kind = kind as string;
	if (LIBRARY_SORTS.some((row) => row.id === sort))
		state.sort = sort as string;
	return state;
}
