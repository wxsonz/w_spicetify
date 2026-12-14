// tests for sys/quiet, one per contract behaviour (B1..B4), on a fake page:
// one target standing for the window, and a later listener on it standing
// for Spotify (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { quiet_make } from "../../../sys/quiet/index.ts";
import type { t_quiet_world } from "../../../sys/quiet/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

type t_fake_event = Event & { at?: string; other?: string };

const HOVERS = ["mouseover", "mouseout", "pointerover", "pointerout"];

// node names: the ones starting with "tile" are in the tiles' grid
function rig()
{
	const f = fake_breaker_world();
	const brk = breaker_make(f.world, () => undefined);
	const page = new EventTarget();
	const heard: string[] = [];
	const resent: string[] = [];
	const world: t_quiet_world =
	{
		target: page,
		ends: (e) =>
		{
			const fake: t_fake_event = e;

			return { at: fake.at ?? null, other: fake.other ?? null };
		},
		is_tile: (node) => typeof node === "string"
			&& node.startsWith("tile"),
		resend: (e, at) =>
		{
			resent.push(`${e.type} ${String(at)}`);
			send(e.type, String(at));
		},
	};
	const quiet = quiet_make(brk, world);
	// Spotify listens after us
	const spotify = (e: Event): void =>
	{
		const fake: t_fake_event = e;

		heard.push(`${e.type} ${fake.at ?? "-"} ${fake.other ?? "-"}`);
	};

	for (const type of [...HOVERS, "click"])
		page.addEventListener(type, spotify);

	function send(type: string, at?: string, other?: string): void
	{
		page.dispatchEvent(Object.assign(new Event(type), { at, other }));
	}
	return { quiet, send, heard, resent };
}

test("B1 a hover event at a node in the tiles goes no further", () =>
{
	const r = rig();

	for (const type of HOVERS)
	{
		r.send(type, "tile 1", "tile 2");
		r.send(type, "tile 1", "card");
		r.send(type, "tile 1");
	}
	assert.deepEqual(r.heard, []);
	assert.deepEqual(r.resent, []);
});

test("B2 one that crosses the grid's edge is sent again with no other end",
	() =>
	{
		const r = rig();

		// the pointer goes from a card onto a tile, then back
		r.send("pointerout", "card", "tile 1");
		r.send("mouseout", "card", "tile 1");
		r.send("pointerover", "card", "tile 1");
		r.send("mouseover", "card", "tile 1");
		assert.deepEqual(r.resent, ["pointerout card", "mouseout card",
			"pointerover card", "mouseover card"]);
		// Spotify hears only the ones sent again: no tile in any of them
		assert.deepEqual(r.heard, ["pointerout card -", "mouseout card -",
			"pointerover card -", "mouseover card -"]);
	});

test("B3 every other event passes as it is", () =>
{
	const r = rig();

	r.send("mouseout", "card", "chip");
	r.send("mouseover", "chip", "card");
	r.send("pointerout", "card");
	r.send("mouseover");
	r.send("click", "tile 1");
	assert.deepEqual(r.heard, ["mouseout card chip", "mouseover chip card",
		"pointerout card -", "mouseover - -", "click tile 1 -"]);
	assert.deepEqual(r.resent, []);
});

test("B4 dispose stops none from then on", () =>
{
	const r = rig();

	r.quiet.dispose();
	r.send("mouseover", "tile 1", "tile 2");
	r.send("mouseout", "card", "tile 1");
	assert.deepEqual(r.heard, ["mouseover tile 1 tile 2",
		"mouseout card tile 1"]);
	assert.deepEqual(r.resent, []);
});
