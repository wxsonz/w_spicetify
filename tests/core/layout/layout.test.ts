// tests for core/layout, one per contract behaviour (B1..B11)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	LAYOUT_DEFAULT, LAYOUT_PRESETS, layout_valid, layout_prune, layout_moved,
	layout_compile, layout_same, layout_takeover, layout_grid_area,
	layout_staged,
} from "../../../core/layout/index.ts";
import type { t_tree, t_sizes } from "../../../core/layout/index.ts";

const NO_SIZES: t_sizes = { w: {}, h: {} };
const LIB_153: t_sizes = { w: {}, h: { "lib:row": 153 } };

// side by side, and stacked
function h(a: t_tree, b: t_tree): t_tree
{
	return { d: "h", a, b };
}

function v(a: t_tree, b: t_tree): t_tree
{
	return { d: "v", a, b };
}

// the owner's layout on 2026-12-09: library strip on top; main, HUD, now
// playing side by side; the player along the bottom
const OWNER = v(v("lib", h("main", h("hud", "right"))), "player");
// lib, HUD, player stacked on the left; main and now playing side by side,
// full height: no row is spanned exactly by a pane that takes the rest
const STACKED = h(v("lib", v("hud", "player")), h("main", "right"));
// main full height on the right; lib, HUD + now playing, player on the left
const LEFT_COLUMN = h(v("lib", v(h("hud", "right"), "player")), "main");

test("B1 valid trees hold every pane once", () =>
{
	const lib_twice = h("lib", h("lib", h("right", h("hud", "player"))));
	assert.equal(layout_valid(LAYOUT_DEFAULT), true);
	assert.equal(layout_valid(OWNER), true);
	assert.equal(layout_valid(h("lib", "main")), false);
	assert.equal(layout_valid(lib_twice), false);
	assert.equal(layout_valid({ d: "x", a: "lib", b: OWNER }), false);
	assert.equal(layout_valid("nope"), false);
	assert.equal(layout_valid(null), false);
});

test("B2 prune replaces a refused pane's split by its sibling", () =>
{
	assert.deepEqual(layout_prune(LAYOUT_DEFAULT, (k) => k !== "hud"),
		v(h("lib", h("main", "right")), "player"));
	assert.equal(layout_prune(LAYOUT_DEFAULT, () => false), null);
});

test("B3 docking splits a pane off and places it on that side", () =>
{
	assert.deepEqual(layout_moved(LAYOUT_DEFAULT, "hud", "main", "l"),
		v(h("lib", h(h("hud", "main"), "right")), "player"));
	assert.deepEqual(layout_moved(LAYOUT_DEFAULT, "player", null, "t"),
		v("player", v(h("lib", h("main", "right")), "hud")));
});

test("B4 swapping trades two leaves only; with no target, nothing", () =>
{
	assert.deepEqual(layout_moved(LAYOUT_DEFAULT, "lib", "player", "swap"),
		v(h("player", h("main", "right")), v("hud", "lib")));
	assert.deepEqual(layout_moved(LAYOUT_DEFAULT, "lib", null, "swap"),
		LAYOUT_DEFAULT);
});

test("B5 tracks: fr takes the rest, auto own size, px when pinned", () =>
{
	const c = layout_compile(LAYOUT_DEFAULT, NO_SIZES);
	assert.deepEqual(c.cols.map((t) => t.css),
		["auto", "minmax(0, 1fr)", "auto"]);
	assert.deepEqual(c.rows.map((t) => t.css),
		["minmax(0, 1fr)", "auto", "auto"]);
	assert.equal(layout_compile(OWNER, LIB_153).rows[0].css, "153px");
});

test("B6 no flexible track: the HUD's takes the rest, else the last", () =>
{
	const c = layout_compile(STACKED, LIB_153);
	const no_hud = layout_compile(
		layout_prune(STACKED, (k) => k !== "hud") as t_tree, LIB_153);
	assert.deepEqual(c.rows.map((t) => t.css),
		["153px", "minmax(0, 1fr)", "auto"]);
	assert.equal(c.rows[1].owner, "hud");
	assert.equal(c.rows[1].filled, true);
	assert.deepEqual(no_hud.rows.map((t) => t.css),
		["153px", "minmax(0, 1fr)"]);
	assert.equal(no_hud.rows[1].owner, "player");
	assert.equal(no_hud.rows[1].filled, true);
});

test("B7 template: banner, nav, one named row per track, columns", () =>
{
	const c = layout_compile(LAYOUT_DEFAULT, NO_SIZES);
	assert.equal(c.template, [
		'"top-banner top-banner top-banner"',
		'    "global-nav global-nav global-nav"',
		'    "left-sidebar main-view right-sidebar" minmax(0, 1fr)',
		'    "tui-hud tui-hud tui-hud" auto',
		'    "now-playing-bar now-playing-bar now-playing-bar" auto'
			+ " / auto minmax(0, 1fr) auto",
	].join("\n"));
});

test("B8 the expanded view: biggest whole-pane rectangle with right", () =>
{
	const covers = (t: t_tree): string[] | undefined =>
		layout_takeover(layout_compile(t, NO_SIZES))?.covers.sort();
	const def = layout_compile(LAYOUT_DEFAULT, NO_SIZES);
	const no_right = layout_prune(LAYOUT_DEFAULT, (k) => k !== "right");
	assert.deepEqual(covers(LAYOUT_DEFAULT), ["lib", "main", "right"]);
	assert.equal(layout_grid_area(def, layout_takeover(def)!.box),
		"3 / 1 / 4 / 4");
	assert.deepEqual(covers(LEFT_COLUMN), ["right"]);
	assert.deepEqual(covers(OWNER), ["right"]);
	assert.deepEqual(covers(STACKED), ["main", "right"]);
	assert.equal(
		layout_takeover(layout_compile(no_right as t_tree, NO_SIZES)), null);
});

test("B9 staged: the HUD is a strip on the player, never covered", () =>
{
	const covers = (t: t_tree): string[] | undefined =>
		layout_takeover(layout_compile(layout_staged(t), NO_SIZES))
			?.covers.sort();
	const no_hud = layout_prune(OWNER, (k) => k !== "hud") as t_tree;
	const no_player = layout_prune(OWNER, (k) => k !== "player") as t_tree;
	// the player standing as a column on the left
	const player_column =
		h("player", v("lib", h("main", h("hud", "right"))));

	assert.deepEqual(layout_staged(OWNER),
		v(v("lib", h("main", "right")), v("hud", "player")));
	assert.deepEqual(covers(OWNER), ["lib", "main", "right"]);
	assert.deepEqual(layout_staged(LAYOUT_DEFAULT), LAYOUT_DEFAULT);
	assert.deepEqual(layout_staged(player_column),
		h(v("hud", "player"), v("lib", h("main", "right"))));
	assert.deepEqual(covers(player_column), ["lib", "main", "right"]);
	assert.equal(layout_staged(no_hud), no_hud);
	assert.equal(layout_staged(no_player), no_player);
	assert.deepEqual(covers(no_hud), ["lib", "main", "right"]);
});

test("B10 the same arrangement, however the trees are nested", () =>
{
	// OWNER's three columns, nested the other way
	const renested = v(v("lib", h(h("main", "hud"), "right")), "player");
	// the HUD a strip under main: a row, not a column
	const turned = v(v("lib", h(v("main", "hud"), "right")), "player");

	assert.equal(layout_same(OWNER, OWNER), true);
	assert.equal(layout_same(OWNER, renested), true);
	assert.equal(layout_same(OWNER, layout_moved(OWNER, "hud", "right",
		"swap")), false);
	assert.equal(layout_same(OWNER, turned), false);
	assert.equal(layout_same(OWNER, LAYOUT_DEFAULT), false);
});

test("B11 the presets: valid, named apart, the default first", () =>
{
	const names = LAYOUT_PRESETS.map((p) => p.name);

	assert.deepEqual(names, ["spotify", "shelf", "deck"]);
	assert.equal(LAYOUT_PRESETS[0].tree, LAYOUT_DEFAULT);
	for (const p of LAYOUT_PRESETS)
	{
		assert.equal(layout_valid(p.tree), true, p.name);
		const twins = LAYOUT_PRESETS.filter((q) =>
			layout_same(p.tree, q.tree));
		assert.deepEqual(twins, [p], p.name);
	}
	assert.equal(Object.isFrozen(LAYOUT_PRESETS), true);
	assert.equal(LAYOUT_PRESETS.every((p) => Object.isFrozen(p)), true);
});
