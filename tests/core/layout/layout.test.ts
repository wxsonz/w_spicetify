// tests for core/layout, one per contract behaviour (B1..B8)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	LAYOUT_DEFAULT, layout_valid, layout_prune, layout_moved, layout_compile, layout_takeover,
	layout_grid_area,
} from "../../../core/layout/index.ts";
import type { t_tree, t_sizes } from "../../../core/layout/index.ts";

const NO_SIZES: t_sizes = { w: {}, h: {} };
// the owner's layout on 2026-12-09: library strip on top; main, HUD, now playing side by side
const OWNER: t_tree = { d: "v", a: { d: "v", a: "lib", b: { d: "h", a: "main", b: { d: "h", a: "hud", b: "right" } } }, b: "player" };
// lib, HUD, player stacked on the left; main and now playing side by side, full height: no row
// is spanned exactly by a pane that takes the rest
const STACKED: t_tree = { d: "h", a: { d: "v", a: "lib", b: { d: "v", a: "hud", b: "player" } }, b: { d: "h", a: "main", b: "right" } };
// main full height on the right; lib, HUD + now playing, player stacked on the left
const LEFT_COLUMN: t_tree = { d: "h", a: { d: "v", a: "lib", b: { d: "v", a: { d: "h", a: "hud", b: "right" }, b: "player" } }, b: "main" };

test("B1 valid trees hold every pane once", () =>
{
	assert.equal(layout_valid(LAYOUT_DEFAULT), true);
	assert.equal(layout_valid(OWNER), true);
	assert.equal(layout_valid({ d: "h", a: "lib", b: "main" }), false);
	assert.equal(layout_valid({ d: "x", a: "lib", b: { d: "h", a: "main", b: { d: "h", a: "right", b: { d: "h", a: "hud", b: "player" } } } }), false);
	assert.equal(layout_valid({ d: "h", a: "lib", b: { d: "h", a: "lib", b: { d: "h", a: "right", b: { d: "h", a: "hud", b: "player" } } } }), false);
	assert.equal(layout_valid("nope"), false);
	assert.equal(layout_valid(null), false);
});

test("B2 prune replaces a refused pane's split by its sibling", () =>
{
	assert.deepEqual(layout_prune(LAYOUT_DEFAULT, (k) => k !== "hud"),
		{ d: "v", a: { d: "h", a: "lib", b: { d: "h", a: "main", b: "right" } }, b: "player" });
	assert.equal(layout_prune(LAYOUT_DEFAULT, () => false), null);
});

test("B3 docking splits a pane off and places it on that side", () =>
{
	assert.deepEqual(layout_moved(LAYOUT_DEFAULT, "hud", "main", "l"),
		{ d: "v", a: { d: "h", a: "lib", b: { d: "h", a: { d: "h", a: "hud", b: "main" }, b: "right" } }, b: "player" });
	assert.deepEqual(layout_moved(LAYOUT_DEFAULT, "player", null, "t"),
		{ d: "v", a: "player", b: { d: "v", a: { d: "h", a: "lib", b: { d: "h", a: "main", b: "right" } }, b: "hud" } });
});

test("B4 swapping trades two leaves only", () =>
{
	assert.deepEqual(layout_moved(LAYOUT_DEFAULT, "lib", "player", "swap"),
		{ d: "v", a: { d: "h", a: "player", b: { d: "h", a: "main", b: "right" } }, b: { d: "v", a: "hud", b: "lib" } });
});

test("B5 tracks: fr for panes that take the rest, auto for own sizes, px when pinned", () =>
{
	const c = layout_compile(LAYOUT_DEFAULT, NO_SIZES);
	assert.deepEqual(c.cols.map((t) => t.css), ["auto", "minmax(0, 1fr)", "auto"]);
	assert.deepEqual(c.rows.map((t) => t.css), ["minmax(0, 1fr)", "auto", "auto"]);
	const pinned = layout_compile(OWNER, { w: {}, h: { "lib:row": 153 } });
	assert.equal(pinned.rows[0].css, "153px");
});

test("B6 an axis with no flexible track hands the rest to the HUD's, else the last auto", () =>
{
	const c = layout_compile(STACKED, { w: {}, h: { "lib:row": 153 } });
	assert.deepEqual(c.rows.map((t) => t.css), ["153px", "minmax(0, 1fr)", "auto"]);
	assert.equal(c.rows[1].owner, "hud");
	assert.equal(c.rows[1].filled, true);
	const no_hud = layout_compile(layout_prune(STACKED, (k) => k !== "hud") as t_tree, { w: {}, h: { "lib:row": 153 } });
	assert.deepEqual(no_hud.rows.map((t) => t.css), ["153px", "minmax(0, 1fr)"]);
	assert.equal(no_hud.rows[1].owner, "player");
	assert.equal(no_hud.rows[1].filled, true);
});

test("B7 template: banner, nav, one named row per track, then the columns", () =>
{
	const c = layout_compile(LAYOUT_DEFAULT, NO_SIZES);
	assert.equal(c.template,
		'"top-banner top-banner top-banner"\n    "global-nav global-nav global-nav"\n'
		+ '    "left-sidebar main-view right-sidebar" minmax(0, 1fr)\n'
		+ '    "tui-hud tui-hud tui-hud" auto\n'
		+ '    "now-playing-bar now-playing-bar now-playing-bar" auto / auto minmax(0, 1fr) auto');
});

test("B8 the expanded view takes the biggest whole-pane rectangle with right, without player", () =>
{
	const def = layout_compile(LAYOUT_DEFAULT, NO_SIZES);
	assert.deepEqual(layout_takeover(def)?.covers.sort(), ["hud", "lib", "main", "right"]);
	assert.equal(layout_grid_area(def, (layout_takeover(def) as { box: { x0: number; y0: number; x1: number; y1: number } }).box), "3 / 1 / 5 / 4");
	const left = layout_compile(LEFT_COLUMN, NO_SIZES);
	assert.deepEqual(layout_takeover(left)?.covers.sort(), ["hud", "lib", "right"]);
	const owner = layout_compile(OWNER, NO_SIZES);
	assert.deepEqual(layout_takeover(owner)?.covers.sort(), ["hud", "lib", "main", "right"]);
	const stacked = layout_compile(STACKED, NO_SIZES);
	assert.deepEqual(layout_takeover(stacked)?.covers.sort(), ["main", "right"]);
	const none = layout_compile(layout_prune(LAYOUT_DEFAULT, (k) => k !== "right") as t_tree, NO_SIZES);
	assert.equal(layout_takeover(none), null);
});
