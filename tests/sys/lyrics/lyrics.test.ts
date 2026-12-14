// tests for sys/lyrics, one per contract behaviour (B1..B3), on a fake size
// watch and a breaker on a fake world (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { lyrics_make } from "../../../sys/lyrics/index.ts";
import type { t_lyrics_el } from "../../../sys/lyrics/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

function rig()
{
	// who is watched (el -> what its size calls), and Sync presses
	const watched = new Map<t_lyrics_el, () => void>();
	const sync = { pressed: 0 };
	const log: string[] = [];
	const lyrics = lyrics_make(
		breaker_make(fake_breaker_world().world, () => undefined),
		{
			watch_size: (el, fn) =>
			{
				log.push("watch");
				watched.set(el, fn);
				return () => void watched.delete(el);
			},
			sync: () => void sync.pressed++,
		});
	return { lyrics, watched, sync, log };
}

test("B1 a followed view's size, first and changed, presses Sync", () =>
{
	const r = rig();
	const view = {};
	r.lyrics.follow(view);
	assert.equal(r.sync.pressed, 0, "not before its size is known");
	// its cell, then a resize
	r.watched.get(view)?.();
	r.watched.get(view)?.();
	assert.equal(r.sync.pressed, 2);
});

test("B2 one watch at a time: the same view once, the last one only", () =>
{
	const r = rig();
	const view = {};
	const other = {};
	r.lyrics.follow(view);
	r.lyrics.follow(view);
	assert.deepEqual(r.log, ["watch"]);
	r.lyrics.follow(other);
	assert.deepEqual([...r.watched.keys()], [other]);
	r.lyrics.follow(null);
	assert.equal(r.watched.size, 0);
	r.lyrics.follow(view);
	assert.deepEqual([...r.watched.keys()], [view], "followed again");
});

test("B3 dispose ends the watch", () =>
{
	const r = rig();
	r.lyrics.follow({});
	r.lyrics.dispose();
	assert.equal(r.watched.size, 0);
	assert.equal(r.sync.pressed, 0);
});
