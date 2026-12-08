// tests for core/palette, one per contract behaviour (B1..B4)
import { test } from "node:test";
import assert from "node:assert/strict";
import { palette_from_theme } from "../../../core/palette/index.ts";

// ansi colours "#c0".."#c15", or as given
function ansi(n: number): string[]
{
	return Array.from({ length: n }, (_, i) => `#c${i}`);
}

function theme(schemes: unknown): string
{
	return JSON.stringify({ ghostty: { schemes } });
}

test("B1 no usable scheme is null", () =>
{
	assert.equal(palette_from_theme("{not json", true), null);
	assert.equal(palette_from_theme("{}", true), null);
	assert.equal(palette_from_theme(theme({ dark: {} }), true), null);
	assert.equal(
		palette_from_theme(theme({ dark: { ansi: ansi(7) } }), true), null);
	assert.equal(
		palette_from_theme(theme({ dark: { ansi: "#000" } }), true), null);
});

test("B2 single, else dark / light by is_dark, else the first", () =>
{
	const two = theme({ light: { ansi: ansi(8).map((c) => `l${c}`) },
		dark: { ansi: ansi(8).map((c) => `d${c}`) } });
	assert.equal(palette_from_theme(two, true)?.red, "d#c1");
	assert.equal(palette_from_theme(two, false)?.red, "l#c1");
	const single = theme({ single: { ansi: ansi(8).map((c) => `s${c}`) },
		dark: { ansi: ansi(8) } });
	assert.equal(palette_from_theme(single, true)?.red, "s#c1");
	const other = theme({ other: { ansi: ansi(8).map((c) => `o${c}`) } });
	assert.equal(palette_from_theme(other, true)?.red, "o#c1");
});

test("B3 the bright half when there, else the normal one", () =>
{
	assert.deepEqual(palette_from_theme(theme({ dark: { ansi: ansi(16) } }),
		true), { red: "#c9", green: "#c10", yellow: "#c11", blue: "#c12",
		magenta: "#c13", cyan: "#c14" });
	const half = ansi(16);
	half[9] = "";
	assert.deepEqual(palette_from_theme(theme({ dark: { ansi: half } }),
		true), { red: "#c1", green: "#c10", yellow: "#c11", blue: "#c12",
		magenta: "#c13", cyan: "#c14" });
	assert.equal(palette_from_theme(theme({ dark: { ansi: ansi(8) } }),
		true)?.cyan, "#c6");
});

test("B4 non-string entries become strings", () =>
{
	const odd = [0, 1, 2, 3, 4, 5, 6, 7];
	assert.equal(palette_from_theme(theme({ dark: { ansi: odd } }),
		true)?.blue, "4");
});
