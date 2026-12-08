// core/layout: a tmux-style split tree of the five panes, compiled to one CSS grid.
// A leaf is a pane; a node splits its box in two, side by side ("h") or stacked ("v").

export type t_leaf = "lib" | "main" | "right" | "hud" | "player";
export type t_node = { d: "h" | "v"; a: t_tree; b: t_tree };
export type t_tree = t_leaf | t_node;
export type t_orient = "row" | "col";
export type t_box = { x0: number; y0: number; x1: number; y1: number; o: t_orient };
export type t_rect = { x0: number; y0: number; x1: number; y1: number };
export type t_track = { kind: "fr" | "auto"; owner: t_leaf | null; css: string; filled: boolean };
// pinned track sizes in px, by axis, keyed "<pane>:<orient>"
export type t_sizes = { w: Record<string, number>; h: Record<string, number> };
export type t_edge = "l" | "r" | "t" | "b" | "swap";
export type t_compiled = {
	boxes: Partial<Record<t_leaf, t_box>>;
	xs: number[];
	ys: number[];
	cols: t_track[];
	rows: t_track[];
	cells: (t_leaf | undefined)[][];
	template: string;
};
export type t_takeover = { box: t_rect; covers: t_leaf[] };

export const AREA: Record<t_leaf, string> =
{
	lib: "left-sidebar",
	main: "main-view",
	right: "right-sidebar",
	hud: "tui-hud",
	player: "now-playing-bar",
};
export const LEAVES = Object.keys(AREA) as t_leaf[];
export const NUM: Record<t_leaf, number> = { lib: 1, main: 2, right: 3, hud: 4, player: 5 };
export const LAYOUT_DEFAULT: t_tree =
{
	d: "v",
	a: { d: "h", a: "lib", b: { d: "h", a: "main", b: "right" } },
	b: { d: "v", a: "hud", b: "player" },
};

export function layout_is_leaf(n: t_tree): n is t_leaf
{
	return typeof n === "string";
}

function layout_leaves(n: t_tree): t_leaf[]
{
	return layout_is_leaf(n) ? [n] : [...layout_leaves(n.a), ...layout_leaves(n.b)];
}

function layout_well_formed(n: unknown): boolean
{
	if (typeof n === "string")
		return (LEAVES as string[]).includes(n);
	if (!n || typeof n !== "object")
		return false;
	const node = n as Record<string, unknown>;
	return (node.d === "h" || node.d === "v")
		&& layout_well_formed(node.a) && layout_well_formed(node.b);
}

export function layout_valid(x: unknown): x is t_tree
{
	if (!layout_well_formed(x))
		return false;
	const l = layout_leaves(x as t_tree);
	return l.length === LEAVES.length && LEAVES.every((k) => l.includes(k));
}

export function layout_prune(n: t_tree, keep: (k: t_leaf) => boolean): t_tree | null
{
	if (layout_is_leaf(n))
		return keep(n) ? n : null;
	const a = layout_prune(n.a, keep);
	const b = layout_prune(n.b, keep);
	return a && b ? { d: n.d, a, b } : a ?? b;
}

export function layout_map_leaves(n: t_tree, f: (k: t_leaf) => t_tree): t_tree
{
	if (layout_is_leaf(n))
		return f(n);
	return { d: n.d, a: layout_map_leaves(n.a, f), b: layout_map_leaves(n.b, f) };
}

// put `id` beside `node` on side `edge`
function layout_beside(node: t_tree, id: t_leaf, edge: Exclude<t_edge, "swap">): t_tree
{
	if (edge === "l")
		return { d: "h", a: id, b: node };
	if (edge === "r")
		return { d: "h", a: node, b: id };
	if (edge === "t")
		return { d: "v", a: id, b: node };
	return { d: "v", a: node, b: id };
}

// `id` docked on `edge` of `target` (a pane, or the whole tree when null), or swapped with it
export function layout_moved(tree: t_tree, id: t_leaf, target: t_leaf | null, edge: t_edge): t_tree
{
	if (edge === "swap")
		return layout_map_leaves(tree, (k) => k === id ? (target ?? k) : k === target ? id : k);
	const rest = layout_prune(tree, (k) => k !== id);
	if (!rest)
		return tree;
	if (target == null)
		return layout_beside(rest, id, edge);
	return layout_map_leaves(rest, (k) => k === target ? layout_beside(k, id, edge) : k);
}

// each pane's size along each axis: "fr" takes what is left, "auto" is the pane's own
function layout_want_w(k: t_leaf, o: t_orient): "fr" | "auto"
{
	if (k === "main")
		return "fr";
	if (k === "lib" || k === "right")
		return "auto";
	return o === "col" ? "auto" : "fr";
}

function layout_want_h(k: t_leaf, o: t_orient): "fr" | "auto"
{
	if (k === "hud" || k === "player")
		return o === "col" ? "fr" : "auto";
	return "fr";
}

const FR = "minmax(0, 1fr)";

export function layout_compile(tree: t_tree, sizes: t_sizes): t_compiled
{
	const boxes: Partial<Record<t_leaf, t_box>> = {};

	/* 1. boxes on a lattice of halvings: cuts that coincide become one grid line */
	(function lay(n: t_tree, x0: number, y0: number, x1: number, y1: number, o: t_orient): void
	{
		if (layout_is_leaf(n))
		{
			boxes[n] = { x0, y0, x1, y1, o };
			return;
		}
		if (n.d === "h")
		{
			const m = (x0 + x1) / 2;
			lay(n.a, x0, y0, m, y1, "col");
			lay(n.b, m, y0, x1, y1, "col");
			return;
		}
		const m = (y0 + y1) / 2;
		lay(n.a, x0, y0, x1, m, "row");
		lay(n.b, x0, m, x1, y1, "row");
	})(tree, 0, 0, 1, 1, "row");
	const ks = Object.keys(boxes) as t_leaf[];
	const box = (k: t_leaf): t_box => boxes[k] as t_box;
	const cuts = (lo: "x0" | "y0", hi: "x1" | "y1"): number[] =>
		[...new Set(ks.flatMap((k) => [box(k)[lo], box(k)[hi]]))].sort((a, b) => a - b);
	const xs = cuts("x0", "x1");
	const ys = cuts("y0", "y1");

	/* 2. tracks: "fr" when a pane spanning exactly it wants the rest, else "auto"; its owner is
	   the first pane spanning exactly it, and a size pinned for the owner is kept */
	const track = (cs: number[], i: number, lo: "x0" | "y0", hi: "x1" | "y1",
		want: (k: t_leaf, o: t_orient) => "fr" | "auto", axis: "w" | "h"): t_track =>
	{
		const own = ks.filter((k) => box(k)[lo] === cs[i] && box(k)[hi] === cs[i + 1])
			.sort((a, b) => LEAVES.indexOf(a) - LEAVES.indexOf(b));
		const kind = !own.length || own.map((k) => want(k, box(k).o)).includes("fr") ? "fr" : "auto";
		const owner = own[0] ?? null;
		const px = owner ? sizes[axis][`${owner}:${box(owner).o}`] ?? 0 : 0;
		const css = px > 0 ? `${Math.round(px)}px` : kind === "fr" ? FR : "auto";
		return { kind, owner, css, filled: false };
	};
	const cols = xs.slice(0, -1).map((_, i) => track(xs, i, "x0", "x1", layout_want_w, "w"));
	const rows = ys.slice(0, -1).map((_, i) => track(ys, i, "y0", "y1", layout_want_h, "h"));

	/* 3. an axis with no track taking the rest would hand the spare room to Spotify's banner and
	   nav rows (they have no size of their own): the HUD's track takes it, else the last auto one */
	for (const tracks of [cols, rows])
	{
		if (tracks.some((t) => t.css.includes("fr")))
			continue;
		const free = tracks.filter((t) => t.css === "auto");
		const t = free.find((f) => f.owner === "hud") ?? free.at(-1);
		if (t)
		{
			t.kind = "fr";
			t.css = FR;
			t.filled = true;
		}
	}

	/* 4. which pane holds each cell, and the grid-template text */
	const cell = (x: number, y: number): t_leaf | undefined =>
		ks.find((k) => box(k).x0 <= x && x < box(k).x1 && box(k).y0 <= y && y < box(k).y1);
	const cells = rows.map((_, j) => cols.map((_, i) =>
		cell((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)));
	const n = cols.length;
	const lines = [
		`"${Array(n).fill("top-banner").join(" ")}"`,
		`"${Array(n).fill("global-nav").join(" ")}"`,
		...rows.map((r, j) => `"${cells[j].map((k) => k ? AREA[k] : "undefined").join(" ")}" ${r.css}`),
	];
	const template = `${lines.join("\n    ")} / ${cols.map((t) => t.css).join(" ")}`;
	return { boxes, xs, ys, cols, rows, cells, template };
}

// a box as grid lines, after the banner and nav rows
export function layout_grid_area(c: t_compiled, b: t_rect): string
{
	return `${c.ys.indexOf(b.y0) + 3} / ${c.xs.indexOf(b.x0) + 1} / `
		+ `${c.ys.indexOf(b.y1) + 3} / ${c.xs.indexOf(b.x1) + 1}`;
}

// the expanded now-playing view is [3] grown to the biggest rectangle of whole panes that holds
// it and leaves the player (the controls) out
export function layout_takeover(c: t_compiled): t_takeover | null
{
	const right = c.boxes.right;
	if (!right)
		return null;
	const ks = Object.keys(c.boxes) as t_leaf[];
	const box = (k: t_leaf): t_box => c.boxes[k] as t_box;
	const others = ks.filter((k) => k !== "right" && k !== "player");
	let best: t_takeover = { box: right, covers: ["right"] };
	let best_area = 0;
	for (let m = 0; m < 1 << others.length; m++)
	{
		const set: t_leaf[] = ["right", ...others.filter((_, i) => m >> i & 1)];
		const u = {
			x0: Math.min(...set.map((k) => box(k).x0)),
			y0: Math.min(...set.map((k) => box(k).y0)),
			x1: Math.max(...set.map((k) => box(k).x1)),
			y1: Math.max(...set.map((k) => box(k).y1)),
		};
		const area = (u.x1 - u.x0) * (u.y1 - u.y0);
		const sum = set.reduce((a, k) => a + (box(k).x1 - box(k).x0) * (box(k).y1 - box(k).y0), 0);
		const is_filled = Math.abs(sum - area) < 1e-9;
		const is_cut = ks.some((k) => !set.includes(k) && box(k).x0 < u.x1 && u.x0 < box(k).x1
			&& box(k).y0 < u.y1 && u.y0 < box(k).y1);
		if (is_filled && !is_cut && area > best_area + 1e-9)
		{
			best_area = area;
			best = { box: u, covers: set };
		}
	}
	return best;
}
