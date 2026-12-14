// tests for core/sheet, one per contract behaviour (B1..B8)
// golden.css was written by the code as it was in tui-hud.ts (092d66d), run
// with the inputs below, so B1 proves the move (PROOF-3). Changed since, on
// purpose (2026-12-12): three selectors that later rules of the same weight
// made dead are out; the expanded shelf's click rules are in. And
// (2026-12-14): the expanded view's lyric lines are sized by its height;
// the shelf's library never scrolls down and its two keys fit a short strip;
// the switch row; the panes' glide, and Spotify's slides off only outside it;
// the two ends of the shelf's rows out while sys/shelf wakes the list; the
// library strip drawn by sys/strip, and Spotify's list out of sight under it;
// the root grid's height and min-height as lengths (B8).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
	sheet_css, sheet_glyphs, sheet_glyph_key, SHEET_ICONS, SHEET_TINTED,
	type t_sheet_inputs,
} from "../../../core/sheet/index.ts";

const GOLDEN = readFileSync(new URL("golden.css", import.meta.url), "utf8");

function fixed(): t_sheet_inputs
{
	const shifts = new Map(sheet_glyphs().map((g) =>
		[sheet_glyph_key(g.codepoint, g.size_px),
			`${g.codepoint}px ${g.size_px}px`]));

	return {
		id: "tui-hud", dot_px: 2, dissolve_ms: 180, hud_h_px: 201,
		hud_w_px: 421, player_w_px: 381, shifts,
	};
}

// the lines of the golden text that other inputs change, as [old, new]
function changed(inputs: t_sheet_inputs): [string, string][]
{
	const before = GOLDEN.split("\n");
	const after = sheet_css(inputs).split("\n");

	assert.equal(after.length, before.length);
	return before.flatMap((line, i): [string, string][] =>
	{
		if (line === after[i])
			return [];
		return [[line, after[i]]];
	});
}

test("B1 the whole text for fixed inputs is the golden file", () =>
{
	assert.equal(sheet_css(fixed()), GOLDEN);
});

test("B2 every icon row has its rules", () =>
{
	const css = sheet_css(fixed());

	assert.equal(SHEET_ICONS.length, 36);
	for (const [selector, codepoint, size_px, extra = ""] of SHEET_ICONS)
	{
		const last = selector.split(", ").at(-1);
		const rule = `content: "\\${codepoint.toString(16)}" !important`;
		const at = css.indexOf(`${last}::before { ${rule}`);

		assert.ok(at >= 0, selector);
		const body = css.slice(at, css.indexOf("}", at));
		assert.ok(body.includes(`400 ${size_px}px/1`), selector);
		assert.ok(body.includes(extra), selector);
		assert.ok(css.includes(`${last} svg, ${last} [class*=`), selector);
	}
});

test("B3 16 dissolve steps each way", () =>
{
	const css = sheet_css(fixed());

	for (const name of ["tui-dissolve-in", "tui-dissolve-out"])
	{
		const from = css.indexOf(`@keyframes ${name}`);
		const end = css.indexOf("\n100% {", from);
		const steps = css.slice(from, end).match(/steps\(1, end\)/g);

		assert.ok(from >= 0 && end > from, name);
		assert.equal(steps?.length, 16, name);
	}
});

test("B4 an input changes only what is made from it", () =>
{
	assert.deepEqual(changed({ ...fixed(), hud_h_px: 7 }),
		[["  --tui-hud-h: 201px;", "  --tui-hud-h: 7px;"]]);
	assert.deepEqual(changed({ ...fixed(), hud_w_px: 7 }),
		[["  --tui-hud-w: 421px;", "  --tui-hud-w: 7px;"]]);
	assert.deepEqual(changed({ ...fixed(), player_w_px: 7 }),
		[["  --tui-player-w: 381px;", "  --tui-player-w: 7px;"]]);
	assert.deepEqual(changed({ ...fixed(), dissolve_ms: 7 }),
		[[":root { --tui-dis: 180ms; }", ":root { --tui-dis: 7ms; }"]]);
	for (const [old, line] of changed({ ...fixed(), id: "other" }))
		assert.equal(line, old.replaceAll("#tui-hud", "#other"));
	const dots = changed({ ...fixed(), dot_px: 3 });
	assert.ok(dots.length > 0);
	for (const [old] of dots)
		assert.ok(old.includes("data:image/svg+xml,"), old.slice(0, 80));
});

test("B5 a shift changes only its glyph's translate", () =>
{
	const inputs = fixed();
	const shifts = new Map(inputs.shifts);

	// the action row's 30 px pause: one rule
	shifts.set(sheet_glyph_key(0xF03E4, 30), "9px 9px");
	const diff = changed({ ...inputs, shifts });
	assert.equal(diff.length, 1);
	assert.equal(diff[0][1],
		diff[0][0].replace(`${0xF03E4}px 30px`, "9px 9px"));
});

test("B6 a glyph without a shift throws", () =>
{
	for (const g of sheet_glyphs())
	{
		const shifts = new Map(fixed().shifts);

		shifts.delete(sheet_glyph_key(g.codepoint, g.size_px));
		assert.throws(() => sheet_css({ ...fixed(), shifts }), /no shift/);
	}
});

test("B7 every rule that draws the page tint is on a tinted element", () =>
{
	// the selector of each rule using the tint, and the SHEET_TINTED entry
	// that selects its elements
	const uses: [string, string][] = [
		["[data-encore-id=\"chip\"]", "[data-encore-id=\"chip\"]"],
		["#main-view[data-tui-photo] .main-view-container "
			+ ".main-entityHeader-headerText > *",
		".main-entityHeader-headerText > *"],
		[".main-entityHeader-headerText > [data-tui-sub]",
			".main-entityHeader-headerText > *"],
		["[data-testid=\"action-bar-row\"] "
			+ "button:not([data-encore-id=\"buttonPrimary\"])",
		"[data-testid=\"action-bar-row\"] button"],
		["[data-testid=\"action-bar-row\"] "
			+ "button:not([data-encore-id=\"buttonPrimary\"]):hover",
		"[data-testid=\"action-bar-row\"] button"],
		["[data-testid=\"action-bar-row\"] "
			+ "[data-encore-id=\"buttonPrimary\"] > span, "
			+ "[data-testid=\"topbar-content\"] "
			+ "[data-encore-id=\"buttonPrimary\"] > span",
		"[data-testid=\"action-bar-row\"] "
			+ "[data-encore-id=\"buttonPrimary\"] > span"],
		["[data-testid=\"action-bar-row\"] "
			+ "button[data-testid=\"watch-feed-entity-button\"][aria-label]",
		"[data-testid=\"action-bar-row\"] button"],
		[".view-homeShortcutsGrid-shortcut",
			".view-homeShortcutsGrid-shortcut"],
	];
	const tinted = SHEET_TINTED.split(", ");
	// each rule of the sheet as [selector, body]; comments are not rules
	const text = sheet_css(fixed()).replace(/\/\*[\s\S]*?\*\//g, "");
	const found = [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
		.filter((m) => m[2].includes("--tui-page-dark"))
		.map((m) => m[1].trim().replace(/\s+/g, " "));

	assert.deepEqual(found, uses.map(([selector]) => selector));
	for (const [selector, entry] of uses)
		assert.ok(tinted.includes(entry), `${selector}: ${entry}`);
	// the topbar's key is in the list by its own entry
	assert.ok(tinted.includes("[data-testid=\"topbar-content\"] "
		+ "[data-encore-id=\"buttonPrimary\"] > span"));
});

test("B8 the root grid's height and min-height are lengths", () =>
{
	const text = sheet_css(fixed()).replace(/\/\*[\s\S]*?\*\//g, "");
	const rule = /\.Root > div\[data-tui-grid\] \{([^}]*)\}/.exec(text);

	for (const name of ["height", "min-height"])
	{
		const found = new RegExp(`(?:^|[;\\s])${name}:([^;]*);`)
			.exec(rule?.[1] ?? "");

		assert.ok(found, `the grid's rule sets ${name}`);
		assert.match(found[1], /\d/, name);
		assert.doesNotMatch(found[1], /%/, name);
		assert.match(found[1], /!important/, name);
	}
});
