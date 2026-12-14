// tests for sys/switch, one per contract behaviour (B1..B6), on a fake row
// of keys, a fake layout and a fake breaker world (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { switch_make } from "../../../sys/switch/index.ts";
import type { t_switch_world } from "../../../sys/switch/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import {
	LAYOUT_DEFAULT, LAYOUT_PRESETS, layout_moved,
} from "../../../core/layout/index.ts";
import type { t_tree } from "../../../core/layout/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

type t_fake_key =
{
	label: string;
	hint: string;
	target: EventTarget;
	lit: boolean;
	hidden: boolean;
	removed: boolean;
	lit_writes: number;
};

// an arrangement that is no preset: the default with the HUD left of main
const MINE = layout_moved(LAYOUT_DEFAULT, "hud", "main", "l");
const OTHER = layout_moved(LAYOUT_DEFAULT, "hud", "main", "r");

function rig(saved: string | null = null, start: t_tree = LAYOUT_DEFAULT)
{
	const f = fake_breaker_world();
	const brk = breaker_make(f.world, () => undefined);
	const row: t_fake_key[] = [];
	const log: string[] = [];
	const saves: string[] = [];
	const keyboard = new EventTarget();
	const shown = { tree: start };
	const world: t_switch_world =
	{
		add_key: (label, hint) =>
		{
			const key: t_fake_key = { label, hint, target: new EventTarget(),
				lit: false, hidden: false, removed: false, lit_writes: 0 };
			row.push(key);
			return {
				target: key.target,
				set_lit: (on) =>
				{
					key.lit = on;
					key.lit_writes++;
				},
				set_hidden: (on) =>
				{
					key.hidden = on;
				},
				remove: () =>
				{
					key.removed = true;
				},
			};
		},
		dock: () => void log.push("dock"),
		stop: () => void log.push("stop"),
		load_own: () => saved,
		save_own: (text) => void saves.push(text),
		key_target: keyboard,
	};
	const asked: t_tree[] = [];
	const sw = switch_make(brk, world, {
		tree: () => shown.tree,
		set_tree: (tree) =>
		{
			asked.push(tree);
			shown.tree = tree;
		},
	});
	const key = (label: string): t_fake_key =>
		row.find((k) => k.label === label) as t_fake_key;
	const click = (label: string): void =>
		void key(label).target.dispatchEvent(new Event("click"));
	const chord = (k: string, more: Partial<KeyboardEventInit> = {})
		: boolean =>
	{
		const e = new Event("keydown", { cancelable: true });
		Object.assign(e, { code: k, ctrlKey: true, altKey: true,
			shiftKey: false, metaKey: false, ...more });
		keyboard.dispatchEvent(e);
		return e.defaultPrevented;
	};
	const lit = (): string[] => row.filter((k) => k.lit).map((k) => k.label);
	return { sw, brk, row, log, saves, shown, asked, key, click, chord, lit };
}

test("B1 the row's keys; a preset's key or number asks for its tree", () =>
{
	const r = rig();

	assert.deepEqual(r.row.map((k) => k.label),
		["hud", "strip", ...LAYOUT_PRESETS.map((p) => p.name), "own"]);
	r.click("shelf");
	assert.equal(r.asked.at(-1), LAYOUT_PRESETS[1].tree);
	assert.equal(r.chord("Digit3"), true);
	assert.equal(r.asked.at(-1), LAYOUT_PRESETS[2].tree);
	assert.equal(r.chord("Digit1"), true);
	assert.equal(r.asked.at(-1), LAYOUT_DEFAULT);
	assert.equal(r.asked.length, 3);
});

test("B2 sync lights the key of the arrangement shown, and only it", () =>
{
	const r = rig();
	// the shelf preset as another value (as read back from storage)
	const shelf: t_tree = JSON.parse(JSON.stringify(LAYOUT_PRESETS[1].tree));

	r.sw.sync();
	assert.deepEqual(r.lit(), ["spotify"]);
	r.shown.tree = LAYOUT_PRESETS[2].tree;
	r.sw.sync();
	assert.deepEqual(r.lit(), ["deck"]);
	const writes = r.row.map((k) => k.lit_writes);
	r.sw.sync();
	assert.deepEqual(r.row.map((k) => k.lit_writes), writes);
	r.shown.tree = shelf;
	r.sw.sync();
	assert.deepEqual(r.lit(), ["shelf"]);
	assert.deepEqual(r.saves, []);
});

test("B3 own: saved once per change, kept to come back to", () =>
{
	const r = rig();

	/* 1. none saved: hidden, its number does nothing */
	assert.equal(r.key("own").hidden, true);
	assert.equal(r.chord("Digit4"), false);
	r.click("own");
	assert.deepEqual(r.asked, []);

	/* 2. an arrangement that is no preset is the user's own */
	r.shown.tree = MINE;
	r.sw.sync();
	assert.deepEqual(r.lit(), ["own"]);
	assert.equal(r.key("own").hidden, false);
	assert.deepEqual(r.saves, [JSON.stringify(MINE)]);

	/* 3. a preset, then back: the saved one is asked for, not saved again */
	r.click("spotify");
	r.sw.sync();
	assert.deepEqual(r.lit(), ["spotify"]);
	assert.equal(r.key("own").hidden, false);
	assert.equal(r.chord("Digit4"), true);
	assert.equal(r.asked.at(-1), MINE);
	r.sw.sync();
	assert.deepEqual(r.lit(), ["own"]);
	assert.deepEqual(r.saves, [JSON.stringify(MINE)]);

	/* 4. another one replaces it */
	r.shown.tree = OTHER;
	r.sw.sync();
	assert.deepEqual(r.saves, [JSON.stringify(MINE), JSON.stringify(OTHER)]);

	/* 5. a saved one is there from the start; bad text is none */
	const kept = rig(JSON.stringify(MINE));
	assert.equal(kept.key("own").hidden, false);
	kept.click("own");
	assert.deepEqual(kept.asked, [MINE]);
	for (const bad of ["{", "\"lib\"", "null"])
		assert.equal(rig(bad).key("own").hidden, true, bad);
});

test("B4 a lent key: hidden until asked for, lit as told, clicked", () =>
{
	const r = rig();

	for (const label of ["hud", "strip"] as const)
	{
		let clicks = 0;

		assert.equal(r.key(label).hidden, true);
		const button = r.sw[`${label}_key`](() => void clicks++, true);

		assert.equal(r.key(label).hidden, false);
		assert.equal(r.key(label).lit, true);
		r.click(label);
		assert.equal(clicks, 1);
		button.set_active(false);
		assert.equal(r.key(label).lit, false);
		button.remove();
		assert.equal(r.key(label).removed, true);
	}
	// one key's click is not the other's
	assert.equal(r.key("hud").hidden, false);
	assert.deepEqual(r.asked, []);
});

test("B5 other chords do nothing", () =>
{
	const r = rig();

	assert.equal(r.chord("Digit2", { ctrlKey: false }), false);
	assert.equal(r.chord("Digit2", { altKey: false }), false);
	assert.equal(r.chord("Digit2", { shiftKey: true }), false);
	assert.equal(r.chord("Digit2", { metaKey: true }), false);
	for (const k of ["Digit0", "Digit5", "Digit9", "KeyH", "ArrowLeft",
		"Numpad2", "2", ""])
		assert.equal(r.chord(k), false, k);
	assert.deepEqual(r.asked, []);
});

test("B6 dispose takes the row off; dock keeps it in the bar", () =>
{
	const r = rig();

	r.sw.dock();
	r.sw.dispose();
	assert.deepEqual(r.log, ["dock", "stop"]);
	r.brk.dispose();
	r.click("deck");
	assert.equal(r.chord("Digit2"), false);
	assert.deepEqual(r.asked, []);
});
