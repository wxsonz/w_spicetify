// sys/arrange: the user's input that changes the layout: resize handles on the
// borders between panes, title drag-to-dock, and the move keys.
import {
	LEAVES, NUM, LAYOUT_DEFAULT, layout_moved,
} from "../../core/layout/index.ts";
import type { t_leaf, t_edge } from "../../core/layout/index.ts";
import type { t_breaker, t_handle } from "../breaker/index.ts";
import type { t_dissolver } from "../dissolve/index.ts";
import type { t_layout, t_layout_el } from "../layout/index.ts";

export type t_arrange_rect =
	{ left: number; top: number; right: number; bottom: number };

export type t_arrange_seg =
{
	ax: "x" | "y";
	i: number; // the grid line, after track i
	left: number;
	top: number;
	width: number;
	height: number;
};

export type t_arrange_handle =
{
	ax: "x" | "y";
	i: number;
	target: EventTarget;
	capture: (pointer_id: number) => void;
	set_on: (on: boolean) => void;
};

export type t_arrange_box =
{
	target: EventTarget;
	handle_of: (target: EventTarget | null) => t_arrange_handle | null;
	shown: () => readonly { ax: "x" | "y"; i: number }[];
	show: (segs: readonly t_arrange_seg[]) => void;
	// the same handles, new places
	move: (segs: readonly t_arrange_seg[]) => void;
	is_dragging: () => boolean;
	clear: () => void;
	remove: () => void;
};

// the grid's computed tracks, gaps, and where its content starts
export type t_arrange_metrics =
{
	cols: number[];
	rows: number[];
	gap_x: number;
	gap_y: number;
	left: number;
	top: number;
};

export type t_arrange_title =
{
	number: number; // the pane's [n]
	target: EventTarget;
	capture: (pointer_id: number) => void;
};

export type t_arrange_sidebar =
	{ min: string; max: string; set: (px: number) => void };

export type t_arrange_drop =
{
	show: (rect: t_arrange_rect, label: string) => void;
	hide: () => void;
	remove: () => void;
};

export type t_arrange_watch =
	{ observe: (el: t_layout_el) => void; stop: () => void };

export type t_arrange_world =
{
	box: t_arrange_box;
	drop: t_arrange_drop;
	window: EventTarget;
	document: EventTarget;
	metrics: () => t_arrange_metrics | null;
	labels: () => readonly t_arrange_rect[];
	watch_sizes: (fn: () => void) => t_arrange_watch;
	pane_of: (target: EventTarget | null) => number | null;
	title_of: (target: EventTarget | null) => t_arrange_title | null;
	// the grid below the nav bar
	dock_area: () => t_arrange_rect | null;
	rect_of: (el: t_layout_el) => t_arrange_rect;
	set_lifted: (host: t_layout_el | null, on: boolean) => void;
	sidebar: (host: t_layout_el) => t_arrange_sidebar | null;
	set_var: (name: string, px: number) => void;
	save_size: (name: "w" | "h" | "pw", px: number) => void;
	hud_up: () => boolean;
	block_pointer: (on: boolean) => void;
	before_place: () => void;
};

export type t_arrange_inputs =
{
	grid: () => Element | null | undefined;
	hud_up: () => boolean;
	block_pointer: (on: boolean) => void;
	before_place: () => void;
};

export type t_arrange_layout = Pick<t_layout, "tree" | "sizes" | "last_grid"
	| "host_of" | "apply" | "set_tree" | "pin_size" | "save_sizes"
	| "drop_size">;

export type t_arrange =
{
	soon: () => void;
	watch: (el: t_layout_el) => void;
	dispose: () => void;
};

const EDGE_PX = 24; // the window's own edge: dock along the whole side
const MIN_PX = 48; // a drag leaves at least this much on each side
const DIRS: Readonly<Record<string, "l" | "r" | "t" | "b">> = Object.freeze(
	{ ArrowLeft: "l", ArrowRight: "r", ArrowUp: "t", ArrowDown: "b" });
const SIDE_NAMES = Object.freeze(
	{ l: "left of", r: "right of", t: "above", b: "below" });

type t_drop_at =
{
	target: t_leaf | null;
	edge: t_edge;
	rect: t_arrange_rect;
	label: string;
};

// what dragging a line resizes: which track, which way, and how
type t_target =
{
	t: number;
	sign: 1 | -1;
	set: (px: number) => void;
	save: (px: number) => void;
};

type t_geom =
{
	cw: number[];
	rw: number[];
	cx: number[];
	ry: number[];
	gx: number;
	gy: number;
};

const leaf_numbered = (n: number | null): t_leaf | null =>
	LEAVES.find((k) => NUM[k] === n) ?? null;

export function arrange_make(breaker: t_breaker, world: t_arrange_world,
	layout: t_arrange_layout, dissolver: t_dissolver): t_arrange
{
	const { box, drop } = world;
	let handle_key = "";
	let frame: t_handle = 0;
	let active: t_leaf = "main"; // the last pane pointed at or focused
	// takes a running drag's listeners and marks off; not breaker.on, whose
	// undo list would grow with every drag
	const drags = new Set<() => void>();

	const geometry = (): t_geom | null =>
	{
		const m = world.metrics();
		const last = layout.last_grid();
		if (!m || !last)
			return null;
		if (m.cols.length !== last.colT.length
			|| m.rows.length !== last.rowT.length + 2)
			return null; // not this template (yet)
		const starts = (sizes: number[], from: number, gap: number) =>
		{
			const out: number[] = [];
			let at = from;
			for (const size of sizes)
			{
				out.push(at);
				at += size + gap;
			}
			return out;
		};
		return { cw: m.cols, rw: m.rows.slice(2),
			cx: starts(m.cols, m.left, m.gap_x),
			ry: starts(m.rows, m.top, m.gap_y).slice(2),
			gx: m.gap_x, gy: m.gap_y };
	};

	// a handle is a run of grid gap that separates two different panes
	const segments = (G: t_geom): t_arrange_seg[] =>
	{
		const last = layout.last_grid()!;
		const cell = last.cellAt;
		const labels = world.labels();
		const segs: t_arrange_seg[] = [];

		/* 1. vertical lines, split into runs of rows where the sides differ */
		for (let i = 0; i + 1 < G.cw.length; i++)
		{
			for (let j = 0; j < G.rw.length;)
			{
				if (cell(i, j) === cell(i + 1, j))
				{
					j++;
					continue;
				}
				let e = j;
				while (e + 1 < G.rw.length
					&& cell(i, e + 1) !== cell(i + 1, e + 1))
					e++;
				segs.push({ ax: "x", i, left: G.cx[i] + G.cw[i],
					top: G.ry[j], width: G.gx,
					height: G.ry[e] + G.rw[e] - G.ry[j] });
				j = e + 1;
			}
		}
		/* 2. horizontal ones; the labels drawn on a border ([n] title,
		   status) sit in this gap: the handle runs around them, so they stay
		   grabbable */
		for (let j = 0; j + 1 < G.rw.length; j++)
		{
			for (let i = 0; i < G.cw.length;)
			{
				if (cell(i, j) === cell(i, j + 1))
				{
					i++;
					continue;
				}
				let e = i;
				while (e + 1 < G.cw.length
					&& cell(e + 1, j) !== cell(e + 1, j + 1))
					e++;
				const top = G.ry[j] + G.rw[j];
				const right = G.cx[e] + G.cw[e];
				let x = G.cx[i];
				const add = (left: number, to: number): void =>
				{
					segs.push({ ax: "y", i: j, left, top, width: to - left,
						height: G.gy });
				};
				const on_it = labels
					.filter((r) => r.top < top + G.gy && r.bottom > top)
					.map((r) => [r.left - 4, r.right + 4] as const)
					.sort((p, q) => p[0] - q[0]);
				for (const [l, r] of on_it)
				{
					if (r <= x || l >= right)
						continue;
					if (l > x)
						add(x, l);
					x = Math.max(x, r);
				}
				if (right > x)
					add(x, right);
				i = e + 1;
			}
		}
		return segs;
	};

	const place = (): void =>
	{
		world.before_place();
		const G = geometry();
		if (!G)
		{
			if (handle_key)
			{
				handle_key = "";
				box.clear();
			}
			return;
		}
		const segs = segments(G);
		const key = JSON.stringify(segs.map((s) => [s.ax, s.i,
			...[s.left, s.top, s.width, s.height].map(Math.round)]));
		if (key === handle_key)
			return;
		handle_key = key;
		// move the same handles: a rebuild mid-drag would drop the capture
		const kids = box.shown();
		if (kids.length === segs.length && segs.every((s, n) =>
			kids[n].ax === s.ax && kids[n].i === s.i))
		{
			box.move(segs);
			return;
		}
		if (box.is_dragging())
		{
			handle_key = ""; // rebuild once it ends
			return;
		}
		box.show(segs);
	};

	const soon = (): void =>
	{
		if (frame)
			return;
		frame = breaker.next_frame("handles", () =>
		{
			frame = 0;
			place();
		});
	};

	// The side with a size of its own (a sidebar, the HUD, the player) is
	// resized and the one that takes what is left is not; when both or neither
	// do, the first. A sidebar column goes through Spotify's own resizer (so
	// collapsing the library still works), the HUD and player through their
	// CSS sizes, anything else pins its grid track
	const resize_target = (ax: "x" | "y", i: number): t_target | null =>
	{
		const last = layout.last_grid()!;
		const sizes = layout.sizes();
		const T = ax === "x" ? last.colT : last.rowT;
		const sides = [i, i + 1];
		const both_own = T[i].kind === "auto" && T[i + 1].kind === "auto";
		if (T[i].kind === "fr" && T[i + 1].kind === "auto")
			sides.reverse();
		// two own-sized sides (main | right | HUD): the left one already has
		// a border against the flexible pane, so this one sizes the right one
		else if (both_own && T[i - 1]?.kind === "fr")
			sides.reverse();
		const axis = ax === "x" ? "w" : "h";
		const pinned = (k: t_leaf): number | undefined =>
			sizes[axis][`${k}:${last.box[k]!.o}`];
		for (const t of sides)
		{
			const k = T[t].owner;
			if (!k)
				continue;
			const o = last.box[k]!.o;
			const sign = t === i ? 1 : -1;
			const own = (name: string, store: "w" | "h" | "pw"): t_target =>
				({ t, sign,
					set: (v) => world.set_var(name, Math.round(v)),
					save: (v) => world.save_size(store, Math.round(v)) });
			if (ax === "x" && (k === "lib" || k === "right") && o === "col")
			{
				const host = layout.host_of(k);
				const input = host && world.sidebar(host);
				if (!input)
					continue;
				const set = (v: number): void =>
				{
					const c = Math.max(Number(input.min) || 0,
						Math.min(Number(input.max) || 1e4, v));
					input.set(Math.round(c));
				};
				return { t, sign, set, save: () => undefined };
			}
			if (k === "hud" && ax === "x" && o === "col")
				return own("--tui-hud-w", "w");
			if (k === "hud" && ax === "y" && o === "row")
				return own("--tui-hud-h", "h");
			if (k === "player" && ax === "x" && o === "col")
				return own("--tui-player-w", "pw");
			if (k === "player" && ax === "y" && o === "row")
				continue; // the bar is as tall as its keys
			// the last track that takes what is left is never pinned: the
			// rest of the window would have nowhere to go
			const has_other = T.some((x, n) => n !== t && x.kind === "fr"
				&& !(x.owner && pinned(x.owner)));
			if (T[t].kind === "fr" && !pinned(k) && !has_other)
				continue;
			const key = `${k}:${o}`;
			return { t, sign,
				set: (v) => layout.pin_size(axis, key, Math.round(v)),
				save: () => layout.save_sizes() };
		}
		return null;
	};

	const resize_start = (event: Event): void =>
	{
		const e = event as PointerEvent;
		const h = box.handle_of(e.target);
		if (!h || e.button !== 0)
			return;
		const G = geometry();
		const target = G && resize_target(h.ax, h.i);
		if (!G || !target)
			return;
		e.preventDefault();
		h.capture(e.pointerId);
		h.set_on(true);
		const sizes = h.ax === "x" ? G.cw : G.rw;
		const from = sizes[target.t];
		const room = sizes[h.i] + sizes[h.i + 1];
		const along = (p: PointerEvent): number =>
			h.ax === "x" ? p.clientX : p.clientY;
		const start = along(e);
		let size = from;
		world.block_pointer(true);
		const move = (ev: Event): void =>
		{
			const by = along(ev as PointerEvent) - start;
			size = Math.max(MIN_PX,
				Math.min(room - MIN_PX, from + target.sign * by));
			target.set(size);
			soon();
		};
		const stop = (): void =>
		{
			h.target.removeEventListener("pointermove", move);
			h.target.removeEventListener("pointerup", up);
			h.target.removeEventListener("pointercancel", up);
			h.set_on(false);
			world.block_pointer(false);
			drags.delete(stop);
		};
		const up = (): void =>
		{
			stop();
			target.save(size);
			soon();
		};
		h.target.addEventListener("pointermove", move);
		h.target.addEventListener("pointerup", up);
		h.target.addEventListener("pointercancel", up);
		drags.add(stop);
	};

	// let go of whatever either side had pinned
	const release_pins = (event: Event): void =>
	{
		const h = box.handle_of(event.target);
		if (!h)
			return;
		const last = layout.last_grid()!;
		const T = h.ax === "x" ? last.colT : last.rowT;
		const axis = h.ax === "x" ? "w" : "h";
		for (const t of [h.i, h.i + 1])
		{
			const k = T[t].owner;
			if (!k)
				continue;
			const key = `${k}:${last.box[k]!.o}`;
			if (layout.sizes()[axis][key])
				layout.drop_size(axis, key);
		}
		layout.apply();
	};

	// a pane that can be pointed at: its cell, if it is on screen
	const shown_rect = (k: t_leaf): t_arrange_rect | null =>
	{
		const host = layout.host_of(k);
		if (!host || (k === "hud" && !world.hud_up()))
			return null;
		const r = world.rect_of(host);
		if (r.right - r.left < 1 || r.bottom - r.top < 1)
			return null;
		return r;
	};

	// where a drop at (x, y) would put pane `id`
	const drop_at = (id: t_leaf, x: number, y: number): t_drop_at | null =>
	{
		const g = world.dock_area();
		if (!g)
			return null;
		const { left, right, top, bottom } = g;
		const w = right - left;
		const h = bottom - top;
		const side = (edge: t_edge, label: string,
			rect: t_arrange_rect): t_drop_at =>
			({ target: null, edge, label, rect });
		if (x - left < EDGE_PX)
			return side("l", "dock left",
				{ left, top, right: left + w / 4, bottom });
		if (right - x < EDGE_PX)
			return side("r", "dock right",
				{ left: right - w / 4, top, right, bottom });
		if (y - top < EDGE_PX && y >= top)
			return side("t", "dock top",
				{ left, top, right, bottom: top + h / 4 });
		if (bottom - y < EDGE_PX)
			return side("b", "dock bottom",
				{ left, top: bottom - h / 4, right, bottom });
		for (const k of LEAVES)
		{
			if (k === id)
				continue;
			const r = shown_rect(k);
			if (!r || x < r.left || x > r.right || y < r.top || y > r.bottom)
				continue;
			const u = (x - r.left) / (r.right - r.left);
			const v = (y - r.top) / (r.bottom - r.top);
			if (u > 0.3 && u < 0.7 && v > 0.3 && v < 0.7)
				return { target: k, edge: "swap", rect: r,
					label: `swap with [${NUM[k]}]` };
			const d = { l: u, r: 1 - u, t: v, b: 1 - v };
			const edge = (Object.keys(d) as (keyof typeof d)[])
				.reduce((a, b) => d[a] <= d[b] ? a : b);
			const mid_x = (r.left + r.right) / 2;
			const mid_y = (r.top + r.bottom) / 2;
			const halves =
			{
				l: { ...r, right: mid_x },
				r: { ...r, left: mid_x },
				t: { ...r, bottom: mid_y },
				b: { ...r, top: mid_y },
			};
			return { target: k, edge, rect: halves[edge],
				label: `${SIDE_NAMES[edge]} [${NUM[k]}]` };
		}
		return null;
	};

	const flash = (k: t_leaf): void =>
	{
		const host = layout.host_of(k);
		if (host)
			dissolver.play(host, "in");
	};

	const move_pane = (id: t_leaf, other: t_leaf | null, edge: t_edge): void =>
	{
		layout.set_tree(layout_moved(layout.tree(), id, other, edge));
		flash(id);
	};

	const title_start = (event: Event): void =>
	{
		const e = event as PointerEvent;
		if (e.button !== 0)
			return;
		const title = world.title_of(e.target);
		const id = title && leaf_numbered(title.number);
		if (!title || !id)
			return;
		e.preventDefault();
		e.stopPropagation();
		title.capture(e.pointerId);
		const x0 = e.clientX;
		const y0 = e.clientY;
		const host = layout.host_of(id);
		let is_dragging = false;
		let at: t_drop_at | null = null;
		const move = (event_: Event): void =>
		{
			const ev = event_ as PointerEvent;
			if (!is_dragging)
			{
				if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5)
					return;
				is_dragging = true;
				world.set_lifted(host, true);
			}
			at = drop_at(id, ev.clientX, ev.clientY);
			if (at)
				drop.show(at.rect, `[${NUM[id]}] ${at.label}`);
			else
				drop.hide();
		};
		const stop = (): void =>
		{
			title.target.removeEventListener("pointermove", move);
			title.target.removeEventListener("pointerup", up);
			title.target.removeEventListener("pointercancel", stop);
			world.window.removeEventListener("keydown", escape, true);
			world.set_lifted(host, false);
			drop.hide();
			drags.delete(stop);
		};
		const up = (): void =>
		{
			stop();
			if (is_dragging && at)
				move_pane(id, at.target, at.edge);
		};
		const escape = (ev: Event): void =>
		{
			if ((ev as KeyboardEvent).key !== "Escape")
				return;
			ev.preventDefault();
			ev.stopPropagation();
			stop();
		};
		title.target.addEventListener("pointermove", move);
		title.target.addEventListener("pointerup", up);
		title.target.addEventListener("pointercancel", stop);
		world.window.addEventListener("keydown", escape, true);
		drags.add(stop);
	};

	// the nearest pane on that side, preferring the most overlap across
	const neighbour = (k: t_leaf, dir: "l" | "r" | "t" | "b"): t_leaf | null =>
	{
		const host = layout.host_of(k);
		if (!host)
			return null;
		const a = world.rect_of(host);
		let best: t_leaf | null = null;
		let best_score = -Infinity;
		for (const other of LEAVES)
		{
			const r = other === k ? null : shown_rect(other);
			if (!r)
				continue;
			const gaps = { l: a.left - r.right, r: r.left - a.right,
				t: a.top - r.bottom, b: r.top - a.bottom };
			const gap = gaps[dir];
			if (gap < -4)
				continue;
			let overlap = Math.min(a.right, r.right)
				- Math.max(a.left, r.left);
			if (dir === "l" || dir === "r")
				overlap = Math.min(a.bottom, r.bottom)
					- Math.max(a.top, r.top);
			if (overlap <= 0)
				continue;
			const score = -gap * 1000 + overlap;
			if (score > best_score)
			{
				best_score = score;
				best = other;
			}
		}
		return best;
	};

	const key_down = (event: Event): void =>
	{
		const e = event as KeyboardEvent;
		if (!e.ctrlKey || !e.altKey || e.metaKey)
			return;
		const is_reset = e.key === "0" && !e.shiftKey;
		const dir = DIRS[e.key];
		if (!is_reset && !dir)
			return;
		e.preventDefault();
		e.stopPropagation();
		if (is_reset)
		{
			layout.set_tree(LAYOUT_DEFAULT);
			return;
		}
		if (e.shiftKey)
		{
			move_pane(active, null, dir);
			return;
		}
		const other = neighbour(active, dir);
		if (other)
			move_pane(active, other, "swap");
	};

	const pointed = (e: Event): void =>
	{
		const k = leaf_numbered(world.pane_of(e.target));
		if (k)
			active = k;
	};

	breaker.on(box.target, "pointerdown", resize_start);
	breaker.on(box.target, "dblclick", release_pins);
	// anything that changes a pane's size (Spotify's own resizers, the
	// window) moves the handles
	const sizes_watch = world.watch_sizes(
		breaker.guard("handleRo", soon, 120));
	breaker.on(world.window, "resize", soon);
	breaker.on(world.document, "pointerdown", pointed, true);
	breaker.on(world.document, "focusin", pointed, true);
	breaker.on(world.document, "pointerdown", title_start, true);
	breaker.on(world.document, "keydown", key_down, true);

	const dispose = (): void =>
	{
		for (const stop of drags)
			stop();
		sizes_watch.stop();
		drop.remove();
		box.remove();
	};

	return { soon, watch: (el) => sizes_watch.observe(el), dispose };
}
