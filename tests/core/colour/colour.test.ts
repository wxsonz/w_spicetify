// tests for core/colour, one per contract behaviour (B1..B6)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	colour_parse, colour_over, colour_css, colour_first_gradient,
	colour_gradient_ends, colour_ramp,
} from "../../../core/colour/index.ts";
import type { t_rgba } from "../../../core/colour/index.ts";

const A = "rgba(255, 0, 0, 0.5)";
const B = "rgb(0, 0, 255)";

test("B5 gradient ends: only top-to-bottom, two stops or more", () =>
{
	const ends = (g: string): [t_rgba, t_rgba] | null =>
		colour_gradient_ends(g);
	const both: [t_rgba, t_rgba] = [[255, 0, 0, 0.5], [0, 0, 255, 1]];
	assert.deepEqual(ends(`linear-gradient(${A}, ${B})`), both);
	assert.deepEqual(ends(`linear-gradient(to bottom, ${A}, ${B})`), both);
	assert.deepEqual(ends(`linear-gradient(180deg, ${A} 0%, ${B} 100%)`),
		both);
	assert.deepEqual(ends(`linear-gradient(in oklab, ${A}, ${B})`), both);
	assert.deepEqual(
		ends(`linear-gradient(${A}, rgb(9, 9, 9) 40%, ${B})`), both);
	assert.equal(ends(`linear-gradient(to top, ${A}, ${B})`), null);
	assert.equal(ends(`linear-gradient(to right, ${A}, ${B})`), null);
	assert.equal(ends(`linear-gradient(90deg, ${A}, ${B})`), null);
	assert.equal(ends(`linear-gradient(in oklab, 0deg, ${A}, ${B})`), null);
	assert.equal(ends(`linear-gradient(${A}, transparent)`), null);
	assert.equal(ends(""), null);
});

test("B6 ramp: the more opaque end gives the dots", () =>
{
	const base: t_rgba = [0, 0, 0, 0];
	assert.deepEqual(colour_ramp([255, 0, 0, 1], [0, 0, 255, 0.5], base),
		{ kind: "fade", dot: "rgba(255,0,0,1)", bg: "rgba(0,0,255,0.5)" });
	assert.deepEqual(colour_ramp([255, 0, 0, 0.5], [0, 0, 255, 1], base),
		{ kind: "rise", dot: "rgba(0,0,255,1)", bg: "rgba(255,0,0,0.5)" });
	assert.equal(colour_ramp([1, 1, 1, 1], [2, 2, 2, 1], base).kind, "fade",
		"a tie is a fade");
	const over_white = colour_ramp([0, 0, 0, 0.5], [0, 0, 0, 0],
		[255, 255, 255, 1]);
	assert.deepEqual(over_white, { kind: "fade",
		dot: "rgba(128,128,128,1)", bg: "rgba(255,255,255,1)" });
});

test("B1 parse: rgb, rgba, space and slash syntax, arrays", () =>
{
	assert.deepEqual(colour_parse("rgb(1, 2, 3)"), [1, 2, 3, 1]);
	assert.deepEqual(colour_parse("rgba(1, 2, 3, 0.5)"), [1, 2, 3, 0.5]);
	assert.deepEqual(colour_parse("rgb(1 2 3 / 0.5)"), [1, 2, 3, 0.5]);
	assert.deepEqual(colour_parse("x rgb(4,5,6) rgb(7,8,9)"), [4, 5, 6, 1]);
	const four = [1, 2, 3, 0.25];
	assert.equal(colour_parse(four), four, "an array of 4 as it is");
	assert.deepEqual(colour_parse([1, 2, 3]), [1, 2, 3, 1]);
	assert.deepEqual(colour_parse("transparent"), [0, 0, 0, 1]);
	assert.deepEqual(colour_parse(""), [0, 0, 0, 1]);
});

test("B4 first gradient: brackets balanced, else empty", () =>
{
	const g = `linear-gradient(${A}, ${B})`;
	assert.equal(colour_first_gradient(`url("x.png"), ${g}, ${g}`), g);
	assert.equal(colour_first_gradient("none"), "");
	assert.equal(colour_first_gradient(`linear-gradient(${A}, rgb(1, 2`),
		"");
});

test("B2 over: source-over by alpha; both transparent is clear", () =>
{
	assert.deepEqual(colour_over([255, 0, 0, 1], [0, 0, 255, 1]),
		[255, 0, 0, 1]);
	assert.deepEqual(colour_over([255, 0, 0, 0.5], [0, 0, 255, 1]),
		[127.5, 0, 127.5, 1]);
	assert.deepEqual(colour_over([255, 0, 0, 0], [0, 0, 255, 0.0005]),
		[0, 0, 0, 0]);
});

test("B3 css: channels rounded, alpha to 3 decimals", () =>
{
	assert.equal(colour_css([1.4, 2.5, 3.6, 0.5]), "rgba(1,3,4,0.5)");
	assert.equal(colour_css([0, 0, 0, 0.12345]), "rgba(0,0,0,0.123)");
	assert.equal(colour_css([0, 0, 0, 1]), "rgba(0,0,0,1)");
});
