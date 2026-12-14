// tests for sys/strip, one per contract behaviour (B1..B14), on a fake pane,
// a fake view, a fake library and player, and a fake breaker world (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { strip_make } from "../../../sys/strip/index.ts";
import type {
	t_strip_hit, t_strip_world,
} from "../../../sys/strip/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

const ALBUM = "spotify:album:0kgt7ngWR07IwPTKdqweZT";
const ARTIST = "spotify:artist:7rT2Rg0fVfv3h3OxKG94yp";
// two items as Spotify's library answers them, and the answer after a third
// was saved
const ANSWER = { items: [
	{ type: "artist", uri: ARTIST, name: "Dustvoxx", pinned: false,
		addedAt: "2021-12-03T05:09:12.000Z" },
	{ type: "album", uri: ALBUM, name: "Food and Musik -Japanese Food-",
		artists: [{ name: "Sakuzyo" }], pinned: false,
		addedAt: "2023-08-07T15:35:16.000Z" },
] };
const MORE = { items: [
	{ type: "show", uri: "spotify:show:79CkJF3UJTHFV8Dse3Oy0P",
		name: "Huberman Lab", publisher: "Scicomm Media" },
	...ANSWER.items,
] };
const ON = JSON.stringify({ on: true, kind: "all", sort: "recents" });

type t_load = { ok: (raw: unknown) => void; fail: () => void };

// let the promises' callbacks run
const settle = (): Promise<void> =>
	new Promise((done) => void setImmediate(done));

function rig(saved: string | null = ON)
{
	const f = fake_breaker_world();
	const brk = breaker_make(f.world, () => undefined);
	const page = { has_pane: true, is_row: true, uri: "", is_paused: false };
	const seen = { mounts: [] as boolean[], shown: [] as string[][],
		marks: [] as string[], keys: [] as string[], saves: [] as string[],
		opened: [] as string[], played: [] as string[], scrolls: [] as number[],
		homes: 0, toggles: 0, placed: 0, lit: [] as boolean[], removed: 0,
		undone: [] as string[] };
	const loads: t_load[] = [];
	const heard = { changed: () => undefined as void,
		playing: () => undefined as void, click: () => undefined as void };
	const target = new EventTarget();
	const field = Object.assign(new EventTarget(), { value: "" });
	const world: t_strip_world =
	{
		pane: () => page.has_pane ? { is_row: () => page.is_row } : null,
		mount: (on) => void seen.mounts.push(on),
		view: {
			target,
			field,
			hit: (e) => (e as Event & { hit?: t_strip_hit }).hit ?? null,
			show: (cards) => void seen.shown.push(cards.map((c) => c.name)),
			set_playing: (uri, is_paused) =>
				void seen.marks.push(`${uri}${is_paused ? " paused" : ""}`),
			set_keys: (kind, sort) => void seen.keys.push(`${kind}/${sort}`),
			scroll_by: (px) => void seen.scrolls.push(px),
			scroll_home: () => void seen.homes++,
		},
		load: () => new Promise((ok, fail) => void loads.push({ ok, fail })),
		on_changed: (fn) =>
		{
			heard.changed = fn;
			return () => void seen.undone.push("changed");
		},
		on_playing: (fn) =>
		{
			heard.playing = fn;
			return () => void seen.undone.push("playing");
		},
		playing: () => ({ uri: page.uri, is_paused: page.is_paused }),
		open: (path) => void seen.opened.push(path),
		play: (uri) => void seen.played.push(uri),
		toggle_play: () => void seen.toggles++,
		load_state: () => saved,
		save_state: (text) => void seen.saves.push(text),
		button: (on_click, active) =>
		{
			heard.click = on_click;
			seen.lit.push(active);
			return {
				set_active: (on) => void seen.lit.push(on),
				remove: () => void seen.removed++,
			};
		},
		placed: () => void seen.placed++,
	};
	const strip = strip_make(brk, world);
	const send = (type: string, more: object = {}, to: EventTarget = target)
	: Event =>
	{
		const e = Object.assign(new Event(type, { cancelable: true }), more);

		to.dispatchEvent(e);
		return e;
	};
	// up, with the first answer shown
	const up = async (answer: unknown = ANSWER): Promise<void> =>
	{
		strip.sync();
		loads[0].ok(answer);
		await settle();
	};
	const last = <T>(list: T[]): T | undefined => list[list.length - 1];

	return { f, strip, page, seen, loads, heard, field, send, up, last };
}

const card = (uri: string): { hit: t_strip_hit } =>
	({ hit: { what: "card", uri } });

test("B1 off: nothing is mounted or loaded", () =>
{
	for (const saved of [null, "{", "7", "[]", "{\"on\":\"yes\"}",
		"{\"on\":false}"])
	{
		const r = rig(saved);

		r.strip.sync();
		assert.deepEqual(r.seen.mounts, [false], String(saved));
		assert.equal(r.loads.length, 0);
		assert.equal(r.strip.is_up(), false);
		assert.deepEqual(r.seen.lit, [false]);
	}
});

test("B2 on and a row: mounted at every sync, loaded once, shown", async () =>
{
	const r = rig(JSON.stringify({ on: true, kind: "album", sort: "a-z" }));

	r.strip.sync();
	assert.equal(r.strip.is_up(), true);
	assert.deepEqual(r.seen.keys, ["albums/a-z"]);
	// nothing read yet: nothing shown yet
	assert.deepEqual(r.seen.shown, []);
	r.loads[0].ok(ANSWER);
	await settle();
	assert.deepEqual(r.seen.shown, [["Food and Musik -Japanese Food-"]]);
	r.strip.sync();
	r.strip.sync();
	assert.deepEqual(r.seen.mounts, [true, true, true]);
	assert.equal(r.loads.length, 1);
	assert.deepEqual(r.seen.lit, [true]);
});

test("B3 a column or no pane: down; up again shows the last, then loads",
	async () =>
	{
		const r = rig();

		await r.up();
		r.page.is_row = false;
		r.strip.sync();
		assert.equal(r.strip.is_up(), false);
		assert.equal(r.last(r.seen.mounts), false);
		r.page.is_row = true;
		r.page.has_pane = false;
		r.strip.sync();
		assert.equal(r.strip.is_up(), false);
		r.page.has_pane = true;
		r.strip.sync();
		assert.equal(r.strip.is_up(), true);
		// the cards of the first answer again, before the second comes
		assert.equal(r.seen.shown.length, 2);
		assert.deepEqual(r.seen.shown[1], r.seen.shown[0]);
		assert.equal(r.loads.length, 2);
		r.loads[1].ok(MORE);
		await settle();
		assert.equal(r.last(r.seen.shown)?.includes("Huberman Lab"), true);
	});

test("B4 the key flips the switch", () =>
{
	const r = rig(null);

	r.heard.click();
	assert.deepEqual(r.seen.saves,
		[JSON.stringify({ on: true, kind: "all", sort: "recents" })]);
	assert.deepEqual(r.seen.lit, [false, true]);
	assert.equal(r.seen.placed, 1);
	r.strip.sync();
	assert.equal(r.strip.is_up(), true);
	r.heard.click();
	assert.deepEqual(r.seen.lit, [false, true, false]);
	assert.equal(r.seen.placed, 2);
	r.strip.sync();
	assert.equal(r.strip.is_up(), false);
});

test("B5 typing filters what was read; Escape empties the field", async () =>
{
	const r = rig();

	await r.up();
	r.field.value = "dust";
	r.send("input", {}, r.field);
	assert.deepEqual(r.last(r.seen.shown), ["Dustvoxx"]);
	assert.equal(r.loads.length, 1);
	assert.equal(r.seen.homes, 1);
	r.send("keydown", { key: "Escape" }, r.field);
	assert.equal(r.field.value, "");
	assert.equal(r.last(r.seen.shown)?.length, 3);
	assert.equal(r.seen.shown.length, 3);
	// an empty field: Escape is not ours, and another key never is
	r.send("keydown", { key: "Escape" }, r.field);
	r.field.value = "x";
	r.send("keydown", { key: "a" }, r.field);
	assert.equal(r.seen.shown.length, 3);
	assert.equal(r.field.value, "x");
});

test("B6 the kind key and the sort key step through their tables",
	async () =>
	{
		const r = rig();

		await r.up();
		r.send("click", { hit: { what: "kind" } });
		assert.deepEqual(r.last(r.seen.shown), ["Liked Songs"]);
		assert.equal(r.last(r.seen.keys), "playlists/recents");
		r.send("click", { hit: { what: "kind" } });
		assert.deepEqual(r.last(r.seen.shown),
			["Food and Musik -Japanese Food-"]);
		r.send("click", { hit: { what: "sort" } });
		assert.equal(r.last(r.seen.keys), "albums/added");
		assert.equal(r.last(r.seen.saves),
			JSON.stringify({ on: true, kind: "album", sort: "added" }));
		assert.equal(r.seen.saves.length, 3);
		assert.equal(r.seen.homes, 3);
		assert.equal(r.loads.length, 1);
	});

test("B7 a click or Enter on a card opens its page", async () =>
{
	const r = rig();

	await r.up({ items: [...ANSWER.items,
		{ type: "concert", uri: "spotify:concert:abc", name: "c" }] });
	r.send("click", card(ALBUM));
	r.send("keydown", { key: "Enter", ...card(ARTIST) });
	// no page; another key; no card; a uri that is not shown
	r.send("click", card("spotify:concert:abc"));
	r.send("keydown", { key: "a", ...card(ALBUM) });
	r.send("click");
	r.send("click", card("spotify:album:other"));
	assert.deepEqual(r.seen.opened, ["/album/0kgt7ngWR07IwPTKdqweZT",
		"/artist/7rT2Rg0fVfv3h3OxKG94yp"]);
});

test("B8 a double click plays a card, or pauses the one playing",
	async () =>
	{
		const r = rig();

		await r.up();
		r.page.uri = ARTIST;
		r.send("dblclick", card(ALBUM));
		assert.deepEqual(r.seen.played, [ALBUM]);
		assert.equal(r.seen.toggles, 0);
		r.send("dblclick", card(ARTIST));
		r.send("dblclick");
		assert.deepEqual(r.seen.played, [ALBUM]);
		assert.equal(r.seen.toggles, 1);
	});

test("B9 the card of what plays is marked", async () =>
{
	const r = rig();

	r.page.uri = ALBUM;
	await r.up();
	assert.deepEqual(r.seen.marks, [ALBUM]);
	r.page.is_paused = true;
	r.heard.playing();
	assert.equal(r.last(r.seen.marks), `${ALBUM} paused`);
	// something that is no card; Liked Songs by its context
	r.page.uri = "spotify:album:other";
	r.heard.playing();
	assert.equal(r.last(r.seen.marks), " paused");
	r.page.uri = "spotify:user:someone:collection";
	r.page.is_paused = false;
	r.heard.playing();
	assert.equal(r.last(r.seen.marks), "spotify:collection:tracks");
});

test("B10 a change, or another context, loads again after a burst",
	async () =>
	{
		const r = rig();

		// not up: nothing
		r.heard.changed();
		r.heard.playing();
		assert.equal(r.f.jobs.size, 0);
		await r.up();
		r.heard.changed();
		r.heard.changed();
		r.heard.changed();
		assert.equal(r.f.jobs.size, 1);
		assert.equal([...r.f.jobs.values()][0].ms, 300);
		assert.equal(r.loads.length, 1);
		r.f.fire_all();
		assert.equal(r.loads.length, 2);
		r.loads[1].ok(MORE);
		await settle();
		assert.equal(r.last(r.seen.shown)?.length, 4);
		// the same context again (play, pause): no load; another: one
		r.heard.playing();
		assert.equal(r.f.jobs.size, 0);
		r.page.uri = ALBUM;
		r.heard.playing();
		r.heard.playing();
		assert.equal(r.f.jobs.size, 1);
		r.f.fire_all();
		assert.equal(r.loads.length, 3);
	});

test("B11 a late answer is dropped", async () =>
{
	const r = rig();

	/* 1. one overtaken by a newer load */
	await r.up();
	r.heard.changed();
	r.f.fire_all();
	r.heard.changed();
	r.f.fire_all();
	assert.equal(r.loads.length, 3);
	r.loads[1].ok(MORE);
	await settle();
	assert.equal(r.seen.shown.length, 1);
	/* 2. one that comes after the strip went down */
	r.page.is_row = false;
	r.strip.sync();
	r.loads[2].ok(MORE);
	await settle();
	assert.equal(r.seen.shown.length, 1);
});

test("B12 a failed load keeps the cards and is counted", async () =>
{
	const r = rig();

	await r.up();
	r.heard.changed();
	r.f.fire_all();
	r.loads[1].fail();
	await settle();
	assert.equal(r.strip.failed(), 1);
	assert.equal(r.seen.shown.length, 1);
	assert.equal(r.strip.is_up(), true);
});

test("B13 a wheel turned up or down scrolls the strip sideways", () =>
{
	const r = rig();

	r.send("wheel", { deltaX: 0, deltaY: 100 });
	r.send("wheel", { deltaX: 3, deltaY: -40 });
	r.send("wheel", { deltaX: 50, deltaY: 10 });
	r.send("wheel", { deltaX: 0, deltaY: 0 });
	assert.deepEqual(r.seen.scrolls, [100, -40]);
});

test("B14 dispose undoes it all", async () =>
{
	const r = rig();

	await r.up();
	r.heard.changed();
	const pending = [...r.f.jobs.keys()];

	r.strip.dispose();
	assert.deepEqual(r.seen.undone, ["changed", "playing"]);
	assert.deepEqual(r.f.cleared, pending);
	assert.equal(r.last(r.seen.mounts), false);
	assert.equal(r.seen.removed, 1);
	assert.equal(r.strip.is_up(), false);
});
