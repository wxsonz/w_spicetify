// tests for sys/arrange, one per contract behaviour (B1..B7), on a fake page
// and a fake layout that records the requests made of it (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrange_make } from "../../../sys/arrange/index.ts";
import type {
	t_arrange_world, t_arrange_layout, t_arrange_seg, t_arrange_handle,
	t_arrange_rect, t_arrange_title,
} from "../../../sys/arrange/index.ts";
import type { t_layout_el, t_layout_grid } from "../../../sys/layout/index.ts";
import {
	LAYOUT_DEFAULT, layout_compile, layout_moved,
} from "../../../core/layout/index.ts";
import type { t_leaf, t_tree } from "../../../core/layout/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { dissolve_make } from "../../../sys/dissolve/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

// lib | main | right side by side, the player under all three
const TREE: t_tree = { d: "v", b: "player", a: { d: "h", a: "lib",
	b: { d: "h", a: "main", b: "right" } } };
// main stacked over the HUD
const STACK: t_tree = { d: "v", a: "main", b: "hud" };

const rect = (left: number, top: number, width: number, height: number)
	: t_arrange_rect =>
	({ left, top, right: left + width, bottom: top + height });

type t_opts = { tree?: t_tree; labels?: t_arrange_rect[]; input?: boolean };

function rig(opts: t_opts = {})
{
	const f = fake_breaker_world();
	const brk = breaker_make(f.world, () => undefined);
	const dissolver = dissolve_make(brk,
		{ reduced_motion: () => true, restart: () => undefined }, 180);
	const tree = opts.tree ?? TREE;
	const compiled = layout_compile(tree, { w: {}, h: {} });
	const grid: t_layout_grid = { box: compiled.boxes,
		colT: compiled.cols, rowT: compiled.rows,
		cellAt: (i, j) => compiled.cells[j]?.[i] };
	const log: string[] = [];
	const sizes = { w: {} as Record<string, number>,
		h: {} as Record<string, number> };
	const hosts = new Map<t_leaf, t_layout_el>();
	const rects = new Map<t_layout_el, t_arrange_rect>();
	const place: [t_leaf, t_arrange_rect][] =
	[
		["lib", rect(0, 100, 200, 500)], ["main", rect(200, 100, 600, 500)],
		["right", rect(800, 100, 200, 500)],
		["player", rect(0, 600, 1000, 100)],
	];
	for (const [leaf, r] of place)
	{
		const host = { id: leaf } as unknown as t_layout_el;
		hosts.set(leaf, host);
		rects.set(host, r);
	}
	const layout: t_arrange_layout =
	{
		tree: () => tree,
		sizes: () => sizes,
		last_grid: () => grid,
		host_of: (k) => hosts.get(k) ?? null,
		apply: () => void log.push("apply"),
		set_tree: (t) => void log.push(`tree ${JSON.stringify(t)}`),
		pin_size: (a, k, px) =>
		{
			sizes[a][k] = px;
			log.push(`pin ${a} ${k} ${px}`);
		},
		save_sizes: () => void log.push("save_sizes"),
		drop_size: (a, k) =>
		{
			delete sizes[a][k];
			log.push(`drop ${a} ${k}`);
		},
	};
	let shown: t_arrange_seg[] = [];
	const writes = { show: 0, move: 0, removed: 0 };
	const marks = new Set<string>();
	const handle_target = new EventTarget();
	const box_target = new EventTarget();
	const title_target = new EventTarget();
	const window_t = new EventTarget();
	const document_t = new EventTarget();
	let handle: t_arrange_handle | null = null;
	let title: t_arrange_title | null = null;
	let pane: number | null = null;
	const world: t_arrange_world =
	{
		window: window_t,
		document: document_t,
		box: {
			target: box_target,
			handle_of: () => handle,
			shown: () => shown,
			show: (s) =>
			{
				writes.show++;
				shown = [...s];
			},
			move: (s) =>
			{
				writes.move++;
				shown = [...s];
			},
			is_dragging: () => marks.has("on"),
			clear: () => { shown = []; },
			remove: () => { writes.removed++; },
		},
		drop: {
			show: (_, label) => void marks.add(`drop ${label}`),
			hide: () =>
			{
				for (const m of marks)
				{
					if (m.startsWith("drop "))
						marks.delete(m);
				}
			},
			remove: () => { writes.removed++; },
		},
		metrics: () =>
		{
			const cols = compiled.cols.map(() => 200);
			const rows = [0, 0, ...compiled.rows.map(() => 300)];
			return { cols, rows, gap_x: 10, gap_y: 10, left: 0, top: 0 };
		},
		labels: () => opts.labels ?? [],
		watch_sizes: () => ({ observe: () => undefined,
			stop: () => void log.push("unwatch") }),
		pane_of: () => pane,
		title_of: () => title,
		dock_area: () => rect(0, 100, 1000, 600),
		rect_of: (el) => rects.get(el) as t_arrange_rect,
		set_lifted: (_, on) =>
		{
			if (on)
				marks.add("lifted");
			else
				marks.delete("lifted");
		},
		sidebar: () =>
		{
			if (!opts.input)
				return null;
			return { min: "100", max: "300",
				set: (px) => void log.push(`input ${px}`) };
		},
		set_var: (n, px) => void log.push(`var ${n} ${px}`),
		save_size: (n, px) => void log.push(`save ${n} ${px}`),
		hud_up: () => true,
		block_pointer: (on) => void log.push(`block ${on}`),
		before_place: () => undefined,
	};
	const arrange = arrange_make(brk, world, layout, dissolver);
	const send = (t: EventTarget, type: string, extra: object = {}): void =>
	{
		const e = new Event(type, { cancelable: true });
		Object.assign(e, { button: 0, pointerId: 1, clientX: 0, clientY: 0,
			ctrlKey: false, altKey: false, shiftKey: false,
			metaKey: false }, extra);
		t.dispatchEvent(e);
	};
	const grab = (ax: "x" | "y", i: number): void =>
	{
		handle = { ax, i, target: handle_target, capture: () => undefined,
			set_on: (on) =>
			{
				if (on)
					marks.add("on");
				else
					marks.delete("on");
			} };
		send(box_target, "pointerdown");
	};
	const drag = (x: number, y: number): void =>
		send(handle_target, "pointermove", { clientX: x, clientY: y });
	const release = (): void => send(handle_target, "pointerup");
	const place_now = (): void =>
	{
		arrange.soon();
		f.fire_all();
	};
	// drag the [n] title from the origin to (x, y)
	const pull = (n: number, x: number, y: number): void =>
	{
		title = { number: n, target: title_target,
			capture: () => undefined };
		pane = n;
		send(document_t, "pointerdown");
		send(title_target, "pointermove", { clientX: x, clientY: y });
	};
	const drop_it = (): void => send(title_target, "pointerup");
	const key = (k: string, extra: object = {}): void =>
		send(document_t, "keydown",
			{ key: k, ctrlKey: true, altKey: true, ...extra });
	const point = (n: number): void =>
	{
		title = null;
		pane = n;
		send(document_t, "focusin");
	};
	const sets = (): string[] => log.filter((l) => l.startsWith("tree "));
	return { f, brk, arrange, log, sizes, marks, writes, compiled, grab, drag,
		release, place_now, pull, drop_it, key, point, sets, send,
		box_target, window_t, title_target, handles: () => shown };
}

const said = (tree: t_tree, k: t_leaf, other: t_leaf | null,
	edge: "l" | "r" | "t" | "b" | "swap"): string =>
	`tree ${JSON.stringify(layout_moved(tree, k, other, edge))}`;

test("B1 handles on the borders, around labels, written once", () =>
{
	const r = rig();
	r.place_now();
	const first = r.handles().map((s) => `${s.ax}${s.i}`);
	assert.deepEqual(first, ["x0", "x1", "y0"]);
	r.place_now();
	assert.deepEqual(r.writes, { show: 1, move: 0, removed: 0 });
	const split = rig({ labels: [rect(50, 318, 40, 14)] });
	split.place_now();
	const across = split.handles().filter((s) => s.ax === "y");
	assert.deepEqual(across.map((s) => [s.left, s.width]),
		[[0, 46], [94, 526]]);
});

test("B2 a drag sizes the side with a size, saved on release", () =>
{
	const r = rig({ tree: STACK });
	r.grab("y", 0);
	r.drag(0, -50);
	assert.deepEqual(r.log, ["block true", "var --tui-hud-h 350"]);
	r.drag(0, 900);
	r.drag(0, -900);
	assert.deepEqual(r.log.slice(2),
		["var --tui-hud-h 48", "var --tui-hud-h 552"]);
	r.release();
	assert.deepEqual(r.log.slice(4), ["block false", "save h 552"]);
	r.drag(0, 5);
	assert.equal(r.log.length, 6);
});

test("B3 sidebar input, pinned tracks and what is never pinned", () =>
{
	const r = rig({ input: true });
	r.grab("x", 0);
	r.drag(900, 0);
	r.release();
	assert.deepEqual(r.log,
		["block true", "input 300", "block false"]);
	// no input: that side is passed over, and the other is the last
	// flexible one, so nothing is sized
	const no_input = rig();
	no_input.grab("x", 0);
	assert.deepEqual(no_input.log, []);
	const row = rig({ tree: { d: "v", a: "main", b: "lib" } });
	row.grab("y", 0);
	row.drag(0, 30);
	assert.deepEqual(row.log.slice(1), ["pin h main:row 330"]);
	row.release();
	assert.equal(row.log.at(-1), "save_sizes");
	const player = rig();
	player.grab("y", 0);
	player.drag(0, 30);
	assert.ok(!player.log.some((l) => l.includes("player")));
});

test("B4 double-click lets go of what either side had pinned", () =>
{
	const r = rig();
	r.sizes.w["lib:col"] = 200;
	r.grab("x", 0);
	r.release();
	r.log.length = 0;
	r.send(r.box_target, "dblclick");
	assert.deepEqual(r.log, ["drop w lib:col", "apply"]);
});

test("B5 a title docks, swaps, or docks along a side, on release", () =>
{
	const r = rig();
	r.pull(1, 3, 3);
	r.drop_it();
	assert.deepEqual(r.sets(), []);
	r.pull(1, 500, 350);
	assert.ok(r.marks.has("drop [1] swap with [2]"));
	assert.deepEqual(r.sets(), []);
	r.drop_it();
	r.pull(1, 210, 350);
	r.drop_it();
	r.pull(1, 500, 120);
	r.drop_it();
	r.pull(1, 500, 690);
	r.drop_it();
	assert.deepEqual(r.sets(), [said(TREE, "lib", "main", "swap"),
		said(TREE, "lib", "main", "l"), said(TREE, "lib", null, "t"),
		said(TREE, "lib", null, "b")]);
	assert.equal(r.marks.size, 0);
	r.pull(1, 500, 350);
	r.send(r.window_t, "keydown", { key: "Escape" });
	r.drop_it();
	r.pull(1, 500, 350);
	r.send(r.title_target, "pointercancel");
	r.drop_it();
	assert.equal(r.sets().length, 4);
	assert.equal(r.marks.size, 0);
});

test("B6 the move keys", () =>
{
	const r = rig();
	r.key("ArrowLeft");
	r.point(3);
	r.key("ArrowDown", { shiftKey: true });
	r.key("0");
	r.key("ArrowLeft", { ctrlKey: false });
	r.key("x");
	assert.deepEqual(r.sets(), [said(TREE, "main", "lib", "swap"),
		said(TREE, "right", null, "b"),
		`tree ${JSON.stringify(LAYOUT_DEFAULT)}`]);
});

test("B7 dispose mid-drag leaves nothing, a release does nothing", () =>
{
	const r = rig({ tree: STACK });
	r.grab("y", 0);
	r.drag(0, -50);
	r.brk.dispose();
	r.arrange.dispose();
	r.log.length = 0;
	r.drag(0, -90);
	r.release();
	r.send(r.box_target, "dblclick");
	r.key("0");
	assert.deepEqual(r.log, []);
	assert.equal(r.marks.size, 0);
	assert.equal(r.writes.removed, 2);

	const t = rig();
	t.pull(1, 500, 350);
	t.brk.dispose();
	t.arrange.dispose();
	t.drop_it();
	assert.deepEqual(t.sets(), []);
	assert.equal(t.marks.size, 0);
});
