// core/dither: an 8x8 Bayer ordered dither drawn as CSS image text (SVG in a
// data URL), sized by the dot, not by the box.
// A vertical ramp done exactly: the dots of threshold level t (1 in every 8x8
// cell) are lit wherever the ramp is above t. 64 levels, each switching at its
// own height: no bands; as SVG with no viewBox and % heights it fits any box.

export type t_dither_kind = "fade" | "rise" | number;

type t_level = { x: number; y: number; t: number };

const SVG_HEAD = "<svg xmlns='http://www.w3.org/2000/svg' width='100%' "
	+ "height='100%'>";

// the 8x8 index matrix, built by doubling 1x1 -> 2x2 -> 4x4 -> 8x8
export function dither_matrix(): number[][]
{
	const quad = [[0, 2], [3, 1]];
	let m = [[0]];

	for (let n = 1; n < 8; n *= 2)
	{
		const prev = m;
		m = [0, 1].flatMap((by) => prev.map((row) => [0, 1].flatMap((bx) =>
			row.map((v) => 4 * v + quad[by][bx]))));
	}
	return m;
}

// every dot with its threshold, row by row
function dither_levels(): t_level[]
{
	return dither_matrix().flatMap((row, y) =>
		row.map((v, x) => ({ x, y, t: (v + 0.5) / 64 })));
}

function dither_url(svg: string): string
{
	return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function dither_dot(lv: t_level, fill: string, dot_px: number): string
{
	return `<rect x='${lv.x * dot_px}' y='${lv.y * dot_px}' `
		+ `width='${dot_px}' height='${dot_px}' fill='${fill}'/>`;
}

function dither_pattern(id: string, dots: string, dot_px: number): string
{
	return `<pattern id='${id}' width='${8 * dot_px}' `
		+ `height='${8 * dot_px}' patternUnits='userSpaceOnUse'>${dots}`
		+ "</pattern>";
}

// even coverage k: one pattern holding every dot below the level
function dither_even(k: number, fill: string, dot_px: number): string
{
	const dots = dither_levels().filter((lv) => lv.t < k)
		.map((lv) => dither_dot(lv, fill, dot_px)).join("");
	return dither_url(`${SVG_HEAD}<defs>${dither_pattern("p", dots, dot_px)}`
		+ "</defs><rect width='100%' height='100%' fill='url(#p)'/></svg>");
}

// the band [top, height] (fractions of the box) where a level's dots show
function dither_span(kind: "fade" | "rise", t: number): [number, number]
{
	if (kind === "fade")
		return [0, 1 - t];
	return [t, 1 - t];
}

const pct = (f: number): number => +(f * 100).toFixed(3);

export function dither_css(kind: t_dither_kind, fill: string, dot_px: number)
	: string
{
	let defs = "";
	let body = "";

	/* 1. a number is even coverage */
	if (typeof kind === "number")
		return dither_even(kind, fill, dot_px);

	/* 2. a ramp: each level's dots in a pattern of its own, over its band */
	dither_levels().forEach((lv, i) =>
	{
		const span = dither_span(kind, lv.t);
		if (span[1] <= 0)
			return;
		defs += dither_pattern(`p${i}`, dither_dot(lv, fill, dot_px), dot_px);
		body += `<rect y='${pct(span[0])}%' width='100%' `
			+ `height='${pct(span[1])}%' fill='url(#p${i})'/>`;
	});
	return dither_url(`${SVG_HEAD}<defs>${defs}</defs>${body}</svg>`);
}
