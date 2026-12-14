// core/layout: a tmux-style split tree of the five panes, compiled to one CSS
// grid. A leaf is a pane; a node splits its box in two, side by side ("h") or
// stacked ("v").

export type t_leaf = "lib" | "main" | "right" | "hud" | "player";
type t_node =
{
	readonly d: "h" | "v";
	readonly a: t_tree;
	readonly b: t_tree;
};
export type t_tree = t_leaf | t_node;
type t_orient = "row" | "col";
type t_rect = { x0: number; y0: number; x1: number; y1: number };
export type t_box = t_rect & { o: t_orient };
type t_want = "fr" | "auto";
export type t_track =
{
	kind: t_want;
	owner: t_leaf | null;
	css: string;
	filled: boolean;
};
// pinned track sizes in px, by axis, keyed "<pane>:<orient>"
export type t_sizes = { w: Record<string, number>; h: Record<string, number> };
export type t_edge = "l" | "r" | "t" | "b" | "swap";
export type t_compiled =
{
	boxes: Partial<Record<t_leaf, t_box>>;
	xs: number[];
	ys: number[];
	cols: t_track[];
	rows: t_track[];
	cells: (t_leaf | undefined)[][];
	template: string;
};
type t_takeover = { box: t_rect; covers: t_leaf[] };

// one axis of the grid: which box edges bound its tracks, what each pane
// wants along it, and where its pinned sizes are kept
type t_axis =
{
	lo: "x0" | "y0";
	hi: "x1" | "y1";
	want: (k: t_leaf, o: t_orient) => t_want;
	key: "w" | "h";
};

export const AREA: Readonly<Record<t_leaf, string>> = Object.freeze(
{
	lib: "left-sidebar",
	main: "main-view",
	right: "right-sidebar",
	hud: "tui-hud",
	player: "now-playing-bar",
});
export const LEAVES: readonly t_leaf[] =
	Object.freeze(Object.keys(AREA) as t_leaf[]);
export const NUM: Readonly<Record<t_leaf, number>> =
	Object.freeze({ lib: 1, main: 2, right: 3, hud: 4, player: 5 });

function layout_frozen(n: t_tree): t_tree
{
	if (layout_is_leaf(n))
		return n;
	return Object.freeze(
		{ d: n.d, a: layout_frozen(n.a), b: layout_frozen(n.b) });
}

export const LAYOUT_DEFAULT: t_tree = layout_frozen(
{
	d: "v",
	a: { d: "h", a: "lib", b: { d: "h", a: "main", b: "right" } },
	b: { d: "v", a: "hud", b: "player" },
});

// the arrangements to switch between, by name (FLOW-4: rows, not branches).
// The first is Spotify's own
export type t_preset = { readonly name: string; readonly tree: t_tree };
export const LAYOUT_PRESETS: readonly t_preset[] = Object.freeze([
	Object.freeze({ name: "spotify", tree: LAYOUT_DEFAULT }),
	// the library a strip of covers on top; main and the HUD side by side
	// under it; now playing down the right; the player along the bottom
	Object.freeze({ name: "shelf", tree: layout_frozen(
	{
		d: "v",
		a: {
			d: "h",
			a: { d: "v", a: "lib", b: { d: "h", a: "main", b: "hud" } },
			b: "right",
		},
		b: "player",
	}) }),
	// five columns, each the window's height: library, standing player,
	// main, the HUD, now playing
	Object.freeze({ name: "deck", tree: layout_frozen(
	{
		d: "h",
		a: { d: "h", a: "lib", b: "player" },
		b: { d: "h", a: "main", b: { d: "h", a: "hud", b: "right" } },
	}) }),
]);

const FR = "minmax(0, 1fr)";

function layout_is_leaf(n: t_tree): n is t_leaf
{
	return typeof n === "string";
}

function layout_leaves(n: t_tree): t_leaf[]
{
	if (layout_is_leaf(n))
		return [n];
	return [...layout_leaves(n.a), ...layout_leaves(n.b)];
}

function layout_well_formed(n: unknown): boolean
{
	if (typeof n === "string")
		return (LEAVES as readonly string[]).includes(n);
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

export function layout_prune(n: t_tree, keep: (k: t_leaf) => boolean)
	: t_tree | null
{
	if (layout_is_leaf(n))
		return keep(n) ? n : null;
	const a = layout_prune(n.a, keep);
	const b = layout_prune(n.b, keep);
	return a && b ? { d: n.d, a, b } : a ?? b;
}

function layout_map_leaves(n: t_tree, f: (k: t_leaf) => t_tree): t_tree
{
	if (layout_is_leaf(n))
		return f(n);
	return { d: n.d, a: layout_map_leaves(n.a, f),
		b: layout_map_leaves(n.b, f) };
}

// put `id` beside `node` on side `edge`
function layout_beside(node: t_tree, id: t_leaf,
	edge: Exclude<t_edge, "swap">): t_tree
{
	if (edge === "l")
		return { d: "h", a: id, b: node };
	if (edge === "r")
		return { d: "h", a: node, b: id };
	if (edge === "t")
		return { d: "v", a: id, b: node };
	return { d: "v", a: node, b: id };
}

// `id` and `other` trade places
function layout_swapped(tree: t_tree, id: t_leaf, other: t_leaf): t_tree
{
	return layout_map_leaves(tree, (k) =>
	{
		if (k === id)
			return other;
		if (k === other)
			return id;
		return k;
	});
}

// `id` docked on `edge` of `target` (a pane, or the whole tree when null), or
// swapped with it; a swap with no target changes nothing
export function layout_moved(tree: t_tree, id: t_leaf, target: t_leaf | null,
	edge: t_edge): t_tree
{
	if (edge === "swap")
		return target == null ? tree : layout_swapped(tree, id, target);
	const rest = layout_prune(tree, (k) => k !== id);
	if (!rest)
		return tree;
	if (target == null)
		return layout_beside(rest, id, edge);
	return layout_map_leaves(rest,
		(k) => k === target ? layout_beside(k, id, edge) : k);
}

// each pane's size along each axis: "fr" takes what is left, "auto" is the
// pane's own
function layout_want_w(k: t_leaf, o: t_orient): t_want
{
	if (k === "main")
		return "fr";
	if (k === "lib" || k === "right")
		return "auto";
	return o === "col" ? "auto" : "fr";
}

function layout_want_h(k: t_leaf, o: t_orient): t_want
{
	if (k === "hud" || k === "player")
		return o === "col" ? "fr" : "auto";
	return "fr";
}

const AXIS_X: t_axis = { lo: "x0", hi: "x1", want: layout_want_w, key: "w" };
const AXIS_Y: t_axis = { lo: "y0", hi: "y1", want: layout_want_h, key: "h" };

// each pane's box on a lattice of halvings of 0..1: cuts that coincide become
// one grid line
function layout_lay(n: t_tree, b: t_box,
	boxes: Partial<Record<t_leaf, t_box>>): void
{
	if (layout_is_leaf(n))
	{
		boxes[n] = b;
		return;
	}
	if (n.d === "h")
	{
		const m = (b.x0 + b.x1) / 2;
		layout_lay(n.a, { x0: b.x0, y0: b.y0, x1: m, y1: b.y1, o: "col" },
			boxes);
		layout_lay(n.b, { x0: m, y0: b.y0, x1: b.x1, y1: b.y1, o: "col" },
			boxes);
		return;
	}
	const m = (b.y0 + b.y1) / 2;
	layout_lay(n.a, { x0: b.x0, y0: b.y0, x1: b.x1, y1: m, o: "row" }, boxes);
	layout_lay(n.b, { x0: b.x0, y0: m, x1: b.x1, y1: b.y1, o: "row" }, boxes);
}

// the grid lines along an axis: every box edge, once, in order
function layout_cuts(boxes: t_box[], axis: t_axis): number[]
{
	const all = boxes.flatMap((b) => [b[axis.lo], b[axis.hi]]);
	return [...new Set(all)].sort((a, b) => a - b);
}

function layout_track_css(kind: t_want, px: number): string
{
	if (px > 0)
		return `${Math.round(px)}px`;
	return kind === "fr" ? FR : "auto";
}

// the tracks between the cuts: "fr" when a pane spanning exactly one wants the
// rest, else "auto"; its owner is the first pane spanning exactly it, and a
// size pinned for the owner is kept
function layout_tracks(boxes: Partial<Record<t_leaf, t_box>>, cuts: number[],
	axis: t_axis, sizes: t_sizes): t_track[]
{
	const ks = LEAVES.filter((k) => boxes[k]);
	const box = (k: t_leaf): t_box => boxes[k] as t_box;
	return cuts.slice(0, -1).map((cut, i) =>
	{
		const own = ks.filter((k) =>
			box(k)[axis.lo] === cut && box(k)[axis.hi] === cuts[i + 1]);
		const wants = own.map((k) => axis.want(k, box(k).o));
		const kind = !own.length || wants.includes("fr") ? "fr" : "auto";
		const owner = own[0] ?? null;
		const px = owner ? sizes[axis.key][`${owner}:${box(owner).o}`] ?? 0 : 0;
		return { kind, owner, css: layout_track_css(kind, px), filled: false };
	});
}

// an axis with no track taking the rest would hand the spare room to
// Spotify's banner and nav rows (they have no size of their own): the HUD's
// track takes it, else the last auto one
function layout_fill(tracks: t_track[]): void
{
	if (tracks.some((t) => t.css.includes("fr")))
		return;
	const free = tracks.filter((t) => t.css === "auto");
	const t = free.find((f) => f.owner === "hud") ?? free.at(-1);
	if (!t)
		return;
	t.kind = "fr";
	t.css = FR;
	t.filled = true;
}

export function layout_compile(tree: t_tree, sizes: t_sizes): t_compiled
{
	const boxes: Partial<Record<t_leaf, t_box>> = {};

	/* 1. boxes, and the grid lines they make */
	layout_lay(tree, { x0: 0, y0: 0, x1: 1, y1: 1, o: "row" }, boxes);
	const ks = LEAVES.filter((k) => boxes[k]);
	const all = ks.map((k) => boxes[k] as t_box);
	const xs = layout_cuts(all, AXIS_X);
	const ys = layout_cuts(all, AXIS_Y);

	/* 2. tracks, one axis at a time; each axis has one that takes the rest */
	const cols = layout_tracks(boxes, xs, AXIS_X, sizes);
	const rows = layout_tracks(boxes, ys, AXIS_Y, sizes);
	layout_fill(cols);
	layout_fill(rows);

	/* 3. which pane holds each cell */
	const holds = (k: t_leaf, x: number, y: number): boolean =>
	{
		const b = boxes[k] as t_box;
		return b.x0 <= x && x < b.x1 && b.y0 <= y && y < b.y1;
	};
	const cells = rows.map((_, j) => cols.map((_, i) =>
	{
		const x = (xs[i] + xs[i + 1]) / 2;
		const y = (ys[j] + ys[j + 1]) / 2;
		return ks.find((k) => holds(k, x, y));
	}));

	/* 4. the grid-template text: banner, nav, then the panes' rows */
	const n = cols.length;
	const names = (row: (t_leaf | undefined)[]): string =>
		row.map((k) => k ? AREA[k] : "undefined").join(" ");
	const lines = [
		`"${Array(n).fill("top-banner").join(" ")}"`,
		`"${Array(n).fill("global-nav").join(" ")}"`,
		...rows.map((r, j) => `"${names(cells[j])}" ${r.css}`),
	];
	const template =
		`${lines.join("\n    ")} / ${cols.map((t) => t.css).join(" ")}`;
	return { boxes, xs, ys, cols, rows, cells, template };
}

// the same arrangement, however the two trees are nested: the same grid,
// with every pane lying the same way
export function layout_same(a: t_tree, b: t_tree): boolean
{
	const none: t_sizes = { w: {}, h: {} };
	const ca = layout_compile(a, none);
	const cb = layout_compile(b, none);

	return ca.template === cb.template
		&& LEAVES.every((k) => ca.boxes[k]?.o === cb.boxes[k]?.o);
}

// a box as grid lines, after the banner and nav rows
export function layout_grid_area(c: t_compiled, b: t_rect): string
{
	return `${c.ys.indexOf(b.y0) + 3} / ${c.xs.indexOf(b.x0) + 1} / `
		+ `${c.ys.indexOf(b.y1) + 3} / ${c.xs.indexOf(b.x1) + 1}`;
}

function layout_area(b: t_rect): number
{
	return (b.x1 - b.x0) * (b.y1 - b.y0);
}

function layout_overlap(a: t_rect, b: t_rect): boolean
{
	return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

// the expanded now-playing view is [3] grown to the biggest rectangle of whole
// panes that holds it and leaves the player (the controls) and the HUD out
export function layout_takeover(c: t_compiled): t_takeover | null
{
	const right = c.boxes.right;
	// in the tree's order, as before: on a tie the first found wins
	const ks = Object.keys(c.boxes) as t_leaf[];
	const box = (k: t_leaf): t_box => c.boxes[k] as t_box;
	let best: t_takeover | null = null;
	let best_area = 0;

	/* 1. no now-playing pane, nothing to grow */
	if (!right)
		return null;
	best = { box: right, covers: ["right"] };

	/* 2. every set of panes with right, without player and HUD ... */
	const others = ks.filter((k) =>
		k !== "right" && k !== "player" && k !== "hud");
	for (let m = 0; m < 1 << others.length; m++)
	{
		const set: t_leaf[] =
			["right", ...others.filter((_, i) => m >> i & 1)];
		const u = {
			x0: Math.min(...set.map((k) => box(k).x0)),
			y0: Math.min(...set.map((k) => box(k).y0)),
			x1: Math.max(...set.map((k) => box(k).x1)),
			y1: Math.max(...set.map((k) => box(k).y1)),
		};

		/* 3. ... whose panes fill their bounding box, which cuts no other */
		const sum = set.reduce((a, k) => a + layout_area(box(k)), 0);
		const is_filled = Math.abs(sum - layout_area(u)) < 1e-9;
		const is_cut = ks.some((k) =>
			!set.includes(k) && layout_overlap(box(k), u));

		/* 4. the biggest one wins; on a tie, the first found */
		if (is_filled && !is_cut && layout_area(u) > best_area + 1e-9)
		{
			best_area = layout_area(u);
			best = { box: u, covers: set };
		}
	}
	return best;
}

// stage mode, while that view is up: the HUD docked as a strip on top of the
// player, so the view never has to hide it
export function layout_staged(tree: t_tree): t_tree
{
	const ks = layout_leaves(tree);

	// layout_moved would put a pruned HUD back in
	if (!ks.includes("hud") || !ks.includes("player"))
		return tree;
	return layout_moved(tree, "hud", "player", "t");
}
