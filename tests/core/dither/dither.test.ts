// tests for core/dither, one per contract behaviour (B1..B5)
import { test } from "node:test";
import assert from "node:assert/strict";
import { dither_matrix, dither_css } from "../../../core/dither/index.ts";

const HEAD = 'url("data:image/svg+xml,';

// the SVG inside a dither_css result
function svg_of(css: string): string
{
	assert.ok(css.startsWith(HEAD) && css.endsWith('")'));
	return decodeURIComponent(css.slice(HEAD.length, -2));
}

// "x,y" of every dot rect (rects with x= and y=) in the SVG
function dots_of(svg: string): string[]
{
	const re = /<rect x='([\d.]+)' y='([\d.]+)'/g;
	return [...svg.matchAll(re)].map((m) => `${m[1]},${m[2]}`);
}

// each dot "x,y" (in dot units) with its threshold, from the matrix
function thresholds(): { at: string; t: number }[]
{
	return dither_matrix().flatMap((row, y) => row.map((v, x) =>
		({ at: `${x},${y}`, t: (v + 0.5) / 64 })));
}

// the bands of a fade / rise SVG: pattern index -> [top %, height %]
function bands_of(svg: string): Map<number, [number, number]>
{
	const re = /<rect y='([\d.]+)%' width='100%' height='([\d.]+)%'/g;
	const fills = /fill='url\(#p(\d+)\)'\/>/g;
	const spans = [...svg.matchAll(re)];
	const ids = [...svg.matchAll(fills)].map((m) => Number(m[1]));
	return new Map(spans.map((m, i) =>
		[ids[i], [Number(m[1]), Number(m[2])] as [number, number]]));
}

test("B2 even coverage k holds exactly the dots with threshold < k", () =>
{
	for (const k of [0, 0.25, 0.5, 1])
	{
		const want = thresholds().filter((d) => d.t < k).map((d) => d.at);
		assert.deepEqual(dots_of(svg_of(dither_css(k, "#000", 1))).sort(),
			want.sort(), `k = ${k}`);
	}
	assert.equal(dots_of(svg_of(dither_css(0, "#000", 1))).length, 0);
	assert.equal(dots_of(svg_of(dither_css(1, "#000", 1))).length, 64);
});

test("B3 fade: threshold t fills from the top down to 1 - t", () =>
{
	const bands = bands_of(svg_of(dither_css("fade", "#000", 1)));
	const levels = thresholds();
	assert.equal(bands.size, 64);
	levels.forEach((d, i) =>
	{
		assert.deepEqual(bands.get(i),
			[0, +((1 - d.t) * 100).toFixed(3)]);
	});
});

test("B4 rise: threshold t covers from t, 1 - t high", () =>
{
	const bands = bands_of(svg_of(dither_css("rise", "#000", 1)));
	const levels = thresholds().filter((d) => 1 - d.t > 0);
	assert.equal(bands.size, levels.length);
	thresholds().forEach((d, i) =>
	{
		assert.deepEqual(bands.get(i),
			[+(d.t * 100).toFixed(3), +((1 - d.t) * 100).toFixed(3)]);
	});
});

test("B1 the matrix holds 0..63 once each", () =>
{
	const m = dither_matrix();
	assert.equal(m.length, 8);
	assert.ok(m.every((row) => row.length === 8));
	assert.deepEqual(m.flat().sort((a, b) => a - b),
		Array.from({ length: 64 }, (_, i) => i));
	m[0][0] = 99;
	assert.equal(dither_matrix()[0][0], 0, "a fresh copy each call");
});

test("B5 a data URL of SVG, with the dot size and fill as given", () =>
{
	const svg = svg_of(dither_css(0.5, "#123456", 1.5));
	assert.ok(svg.startsWith("<svg xmlns='http://www.w3.org/2000/svg'"));
	assert.ok(svg.includes("width='12' height='12'"), "cell = 8 dots");
	assert.ok(svg.includes("width='1.5' height='1.5' fill='#123456'"));
	const fade = svg_of(dither_css("fade", "#fff", 2));
	assert.ok(fade.includes("<rect x='0' y='0' width='2' height='2'"));
});
