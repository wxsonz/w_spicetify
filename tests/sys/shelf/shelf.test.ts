// tests for sys/shelf, one per contract behaviour (B1..B19), on a fake
// library pane and bar (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { shelf_make } from "../../../sys/shelf/index.ts";
import type {
	t_shelf_img, t_shelf_world,
} from "../../../sys/shelf/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

const SMALL = "spotify:image:ab67616d000011eb0123456789abcdef01234567";
const BIG = "https://i.scdn.co/image/ab67616d0000b2730123456789abcdef01234567";
const OTHER = "https://mosaic.scdn.co/60/whatever";
const SMALL_2 = "spotify:image:ab67616d000011ebfedcba9876543210fedcba98";
const BIG_2 = "https://i.scdn.co/image/"
	+ "ab67616d0000b273fedcba9876543210fedcba98";

type t_img = t_shelf_img & { attrs: Map<string, string> };

function img(attrs: Record<string, string>): t_img
{
	const map = new Map(Object.entries(attrs));
	return {
		attrs: map,
		dataset: {},
		isConnected: true,
		getAttribute: (n) => map.get(n) ?? null,
		setAttribute: (n, v) => void map.set(n, v),
		removeAttribute: (n) => void map.delete(n),
	};
}

// scroll events carry the fake target, which a real Event cannot
class t_targets extends EventTarget
{
	scrolled: EventTarget | null = null;
}

function rig(images: t_img[] = [])
{
	const f = fake_breaker_world();
	const brk = breaker_make(f.world, () => undefined);
	const log: string[] = [];
	const state =
	{
		here: true, row: true, mini: false, head: true, height: 180,
		scale: "", mounted: false, typing: false, label: "",
		sort: "Recents, List view" as string | null,
		filter: "" as string | null,
		button: true,
		// Spotify's rows are on the page (B17..B19 put them there)
		rows: false,
	};
	// the box of Spotify's rows: where it is, and what it was told
	const rows =
	{
		left: 80, scroller: { left: 80, top: 64 },
		top: null as (() => number) | null, waking: false,
		stands: 0, clears: 0,
	};
	const field = Object.assign(new EventTarget(), { value: "" });
	const sort_key = new EventTarget();
	const scroll_target = new t_targets();
	const inside = new EventTarget();
	const world: t_shelf_world =
	{
		lib: () => !state.here ? null : {
			is_row: () => state.row,
			is_mini: () => state.mini,
			list: () => ({
				height_px: () => state.height,
				scale: () => state.scale,
				set_scale: (v) =>
				{
					log.push(`scale ${v}`);
					state.scale = v;
				},
				images: () => images,
				contains: (t) => t === scroll_target.scrolled,
				rows: () => !state.rows ? null : {
					left: () => rows.left,
					scroller: () => rows.scroller,
					stood: () => rows.top !== null,
					stand: (top) =>
					{
						rows.stands++;
						rows.top = top;
					},
					set_waking: (on) =>
					{
						rows.waking = on;
					},
				},
			}),
			has_head: () => state.head,
			mount_bar: () =>
			{
				state.mounted = true;
			},
			filter: () => state.filter === null ? null : {
				value: () => state.filter ?? "",
				type: (text) =>
				{
					log.push(`type ${text}`);
					state.filter = text;
				},
			},
			open_search: () =>
			{
				if (state.button)
					log.push("search");
				return state.button;
			},
			sort: () => state.sort === null ? null : {
				label: state.sort,
				click: () => void log.push("sort"),
			},
			minimize: () => void log.push("minimize"),
		},
		bar: {
			field,
			sort_key,
			set_sort_label: (text) =>
			{
				state.label = text;
			},
			is_typing: () => state.typing,
			focus: () => void log.push("focus"),
			remove: () =>
			{
				state.mounted = false;
			},
		},
		scroll_target,
		clear_scales: () =>
		{
			state.scale = "";
		},
		clear_stood: () =>
		{
			rows.clears++;
			rows.top = null;
			rows.waking = false;
		},
		on_scrolled: () => void log.push("scrolled"),
	};
	const shelf = shelf_make(brk, world);
	// the top the rows' box reports now; null while it reports its own
	const top = (): number | null => rows.top ? rows.top() : null;

	return {
		shelf, state, log, field, sort_key, scroll_target, inside, f, rows,
		top,
	};
}

test("B1 only known thumbnail sizes get the 640 px picture", () =>
{
	const known = img({ src: SMALL });
	const unknown = img({ src: OTHER });
	const own = img({ src: OTHER, srcset: "a 1x" });
	const r = rig([known, unknown, own]);
	r.shelf.sync();
	assert.equal(known.attrs.get("srcset"), `${BIG} 640w`);
	assert.equal(known.attrs.get("sizes"), "120px");
	assert.equal(unknown.attrs.has("srcset"), false);
	assert.equal(unknown.attrs.has("sizes"), false);
	assert.equal(own.attrs.get("srcset"), "a 1x");
	assert.equal(own.attrs.get("sizes"), "120px");
});

test("B2 a recycled picture loses only our srcset", () =>
{
	const ours = img({ src: SMALL });
	const theirs = img({ src: OTHER, srcset: "a 1x" });
	const r = rig([ours, theirs]);
	r.shelf.sync();
	ours.attrs.set("src", OTHER);
	theirs.attrs.set("src", `${OTHER}2`);
	r.shelf.sync();
	assert.equal(ours.attrs.has("srcset"), false);
	assert.equal(ours.dataset.tuiOwnSet, undefined);
	assert.equal(theirs.attrs.get("srcset"), "a 1x");
});

test("B3 dispose gives back exactly what each picture had", () =>
{
	const bare = img({ src: SMALL });
	const full = img({ src: SMALL, srcset: "a 1x", sizes: "" });
	const r = rig([bare, full]);
	r.shelf.sync();
	r.state.height = 270;
	r.shelf.sync();
	r.shelf.dispose();
	assert.deepEqual([...bare.attrs], [["src", SMALL]]);
	assert.equal(full.attrs.get("srcset"), "a 1x");
	assert.equal(full.attrs.get("sizes"), "");
	assert.deepEqual(bare.dataset, {});
	assert.deepEqual(full.dataset, {});
	assert.equal(r.state.scale, "");
	assert.equal(r.state.mounted, false);
});

test("B4 a picture scrolled away is forgotten", () =>
{
	const gone = img({ src: SMALL });
	const images = [gone];
	const r = rig(images);
	r.shelf.sync();
	gone.isConnected = false;
	images.length = 0;
	r.shelf.sync();
	r.shelf.dispose();
	assert.equal(gone.attrs.get("srcset"), `${BIG} 640w`);
});

test("B5 the scale follows the strip's height, only in a row", () =>
{
	const one = img({ src: SMALL });
	const r = rig([one]);
	r.state.row = false;
	r.shelf.sync();
	assert.deepEqual(r.log, []);
	assert.equal(one.attrs.has("srcset"), false);
	r.state.row = true;
	r.state.height = 100;
	r.shelf.sync();
	assert.equal(r.state.scale, "1.700");
	r.state.mini = true;
	r.shelf.sync();
	assert.equal(r.state.scale, "1.389");
	r.state.height = 10;
	r.shelf.sync();
	assert.equal(r.state.scale, "1.000");
	r.state.row = false;
	r.shelf.sync();
	assert.equal(r.state.scale, "");
});

test("B6 the bar is there only for a row, non-mini library", () =>
{
	const r = rig();
	r.shelf.sync();
	assert.equal(r.state.mounted, true);
	assert.equal(r.state.label, "Recents");
	r.state.sort = null;
	r.shelf.sync();
	assert.equal(r.state.label, "sort");
	for (const key of ["row", "head", "here", "mini"] as const)
	{
		r.shelf.sync();
		assert.equal(r.state.mounted, true, key);
		r.state[key] = key === "mini";
		r.shelf.sync();
		assert.equal(r.state.mounted, false, key);
		r.state[key] = key !== "mini";
	}
});

test("B7 a row library is kept out of the full-window mode", () =>
{
	const r = rig();
	const pressed = (): number =>
	{
		r.log.length = 0;
		r.shelf.sync();
		return r.log.filter((l) => l === "minimize").length;
	};
	assert.equal(pressed(), 1);
	r.state.mini = true;
	assert.equal(pressed(), 1);
	r.state.row = false;
	assert.equal(pressed(), 0);
});

test("B8 the field follows Spotify's filter unless typed in", () =>
{
	const r = rig();
	r.state.filter = "abc";
	r.shelf.sync();
	assert.equal(r.field.value, "abc");
	r.state.typing = true;
	r.state.filter = "abcd";
	r.shelf.sync();
	assert.equal(r.field.value, "abc");
});

test("B9 typing and Escape reach Spotify's filter", () =>
{
	const r = rig();
	const escape = (): Event & { stopped: boolean } =>
	{
		const e = Object.assign(new Event("keydown"),
			{ key: "Escape", stopped: false });
		e.stopPropagation = () =>
		{
			e.stopped = true;
		};
		r.field.dispatchEvent(e);
		return e;
	};
	r.field.value = "ab";
	r.field.dispatchEvent(new Event("input"));
	assert.equal(r.state.filter, "ab");
	assert.equal(escape().stopped, true);
	assert.equal(r.field.value, "");
	assert.equal(r.state.filter, "");
	assert.equal(escape().stopped, false);
});

test("B10 the sort key clicks Spotify's", () =>
{
	const r = rig();
	r.sort_key.dispatchEvent(new Event("click"));
	assert.deepEqual(r.log, ["sort"]);
});

test("B11 only a scroll of the scaled list is reported", () =>
{
	const r = rig();
	const scroll = (): number =>
	{
		const e = new Event("scroll");
		Object.defineProperty(e, "target", { value: r.inside });
		r.log.length = 0;
		r.scroll_target.dispatchEvent(e);
		return r.log.length;
	};
	r.scroll_target.scrolled = r.inside;
	assert.equal(scroll(), 0);
	r.shelf.sync();
	assert.equal(scroll(), 1);
	r.scroll_target.scrolled = null;
	assert.equal(scroll(), 0);
	// a column again: its list is no longer the scaled one
	r.scroll_target.scrolled = r.inside;
	r.state.row = false;
	r.shelf.sync();
	assert.equal(scroll(), 0);
});

function type(r: ReturnType<typeof rig>, text: string): void
{
	r.field.value = text;
	r.field.dispatchEvent(new Event("input"));
}

test("B12 without Spotify's input: search opened, then typed into", () =>
{
	const r = rig();
	r.state.filter = null;
	r.state.typing = true;
	type(r, "a");
	// Spotify's search takes the focus: the field must still not be reset
	r.state.typing = false;
	type(r, "ab");
	assert.deepEqual(r.log, ["search"]);
	r.f.fire_all();
	r.shelf.sync();
	assert.equal(r.field.value, "ab");
	r.state.filter = "";
	r.shelf.sync();
	assert.equal(r.field.value, "ab");
	r.log.length = 0;
	r.f.fire_all();
	assert.deepEqual(r.log, ["type ab", "focus"]);
	assert.equal(r.f.jobs.size, 0);
	assert.equal(r.shelf.missed(), 0);

	const empty = rig();
	empty.state.filter = null;
	type(empty, "");
	assert.deepEqual(empty.log, []);
	assert.equal(empty.f.jobs.size, 0);
});

test("B13 no button or no input in time: counted, nothing typed", () =>
{
	const r = rig();
	r.state.filter = null;
	r.state.button = false;
	type(r, "a");
	assert.equal(r.shelf.missed(), 1);
	assert.equal(r.f.jobs.size, 0);
	r.state.button = true;
	type(r, "ab");
	for (let i = 0; i < 10; i++)
	{
		assert.equal(r.shelf.missed(), 1);
		assert.deepEqual([...r.f.jobs.values()].map((j) => j.ms), [100]);
		r.f.fire_all();
	}
	assert.equal(r.shelf.missed(), 2);
	assert.equal(r.f.jobs.size, 0);
	r.log.length = 0;
	type(r, "abc");
	assert.deepEqual(r.log, ["search"]);
});

test("B14 dispose ends a wait", () =>
{
	const r = rig();
	r.state.filter = null;
	type(r, "a");
	r.shelf.dispose();
	assert.equal(r.f.jobs.size, 0);
});

test("B15 a library that left the row gives its pictures back", () =>
{
	const bare = img({ src: SMALL });
	const full = img({ src: OTHER, srcset: "a 1x" });
	const gone = img({ src: SMALL });
	const r = rig([bare, full, gone]);
	r.shelf.sync();
	gone.isConnected = false;
	r.state.row = false;
	r.shelf.sync();
	assert.deepEqual([...bare.attrs], [["src", SMALL]]);
	assert.deepEqual([...full.attrs], [["src", OTHER], ["srcset", "a 1x"]]);
	assert.deepEqual(bare.dataset, {});
	assert.deepEqual(full.dataset, {});
	assert.equal(gone.attrs.get("srcset"), `${BIG} 640w`, "B4");
	// a row again: sharp again, and dispose still knows what they had
	r.state.row = true;
	r.shelf.sync();
	assert.equal(bare.attrs.get("srcset"), `${BIG} 640w`);
	r.shelf.dispose();
	assert.deepEqual([...bare.attrs], [["src", SMALL]]);
});

test("B16 a recycled row gives back the srcset Spotify wrote last", () =>
{
	const synced = img({ src: SMALL, srcset: "a 1x" });
	const late = img({ src: SMALL, srcset: "a 1x" });
	const r = rig([synced, late]);
	r.shelf.sync();
	// Spotify renders the next item into the row: its src, its own srcset
	synced.attrs.set("src", SMALL_2);
	synced.attrs.set("srcset", "b 1x");
	r.shelf.sync();
	assert.equal(synced.attrs.get("srcset"), `${BIG_2} 640w`);
	// and into this one after our last look
	late.attrs.set("src", SMALL_2);
	late.attrs.set("srcset", "b 1x");
	r.shelf.dispose();
	assert.equal(synced.attrs.get("srcset"), "b 1x");
	assert.equal(late.attrs.get("srcset"), "b 1x");
});

test("B17 the rows' box reports the top it would have standing upright", () =>
{
	const r = rig();
	// no rows yet: nothing to stand
	r.shelf.sync();
	assert.equal(r.top(), null);
	// a row 180 px tall: k = 2; the box is 2000 px along the strip, to
	// the left of its scroller: 1000 px above its top, upright
	r.state.rows = true;
	r.shelf.sync();
	r.rows.left = -1920;
	assert.equal(r.top(), 64 - 1000);
	// the strip resized: the k of the moment it is asked
	r.state.height = 360;
	r.shelf.sync();
	assert.equal(r.top(), 64 - 500);
	// stood once
	assert.equal(r.rows.stands, 1);
});

test("B18 a box newly stood is woken until the second frame after", () =>
{
	const r = rig();
	r.state.rows = true;
	r.shelf.sync();
	assert.equal(r.rows.waking, true);
	r.f.fire_all();
	assert.equal(r.rows.waking, true);
	r.f.fire_all();
	assert.equal(r.rows.waking, false);
	// stood already: not woken again
	r.shelf.sync();
	assert.equal(r.rows.waking, false);
	assert.equal(r.f.jobs.size, 0);
});

test("B19 a library that left the row, or a dispose, clears the stood", () =>
{
	const r = rig();
	r.state.rows = true;
	r.shelf.sync();
	assert.notEqual(r.top(), null);
	r.state.row = false;
	r.shelf.sync();
	assert.equal(r.top(), null);
	// a row again: stood again; dispose clears it
	r.state.row = true;
	r.shelf.sync();
	assert.notEqual(r.top(), null);
	r.shelf.dispose();
	assert.equal(r.top(), null);
	assert.equal(r.rows.clears, 2);
});
