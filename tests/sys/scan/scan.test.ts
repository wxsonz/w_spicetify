// tests for sys/scan, one per contract behaviour (B1..B9), on a fake page
// and a fake breaker world (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { scan_make } from "../../../sys/scan/index.ts";
import type { t_scan_el, t_scan_world } from "../../../sys/scan/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

type t_el = t_scan_el &
{
	name: string;
	attrs: Map<string, string>;
	found: Map<string, t_el[]>;
	inside: boolean;
};

function el(name: string, classes: string[] = []): t_el
{
	const attrs = new Map<string, string>();
	const found = new Map<string, t_el[]>();
	const self: t_el =
	{
		name,
		attrs,
		found,
		inside: false,
		nodeType: 1,
		isConnected: true,
		children: [],
		parentElement: null,
		classList: { contains: (c) => classes.includes(c) },
		closest: () => self.inside ? self : null,
		querySelector: (s) => found.get(s)?.[0] ?? null,
		querySelectorAll: (s) => found.get(s) ?? [],
		getAttribute: (n) => attrs.get(n) ?? null,
		hasAttribute: (n) => attrs.has(n),
		setAttribute: (n, v) => void attrs.set(n, v),
		removeAttribute: (n) => void attrs.delete(n),
	};
	return self;
}

const SCAN = "div, section, header, a";
const HEADS = "[role=\"columnheader\"]";
const TITLES = ".main-entityHeader-headerText";

function rig()
{
	const f = fake_breaker_world();
	const brk = breaker_make(f.world, () => undefined);
	const log: string[] = [];
	const page = new Map<string, t_el[]>();
	const root = el("root");
	const grid = el("grid");
	grid.parentElement = el("Root", ["Root"]);
	const area = el("area");
	grid.children = [area];
	const watch =
	{
		add: (..._n: t_el[]) => undefined as void,
		options: {} as object,
		stopped: false,
	};
	const world: t_scan_world =
	{
		root,
		grid: () => grid,
		grid_area: () => "main-view",
		all: (s) => page.get(s) ?? [],
		watch: (fn, options) =>
		{
			watch.options = options;
			watch.add = (...n) => fn([{ addedNodes: n }]);
			return () =>
			{
				watch.stopped = true;
			};
		},
		classify: (e) => void log.push((e as t_el).name),
		ramp: () => void log.push("ramp"),
		scanned: () => void log.push("scanned"),
	};
	const scan = scan_make(brk, world, "tui-hud");
	const flush = (): string[] =>
	{
		log.length = 0;
		f.fire_all();
		return [...log];
	};
	return { f, scan, log, page, root, grid, area, watch, flush };
}

test("B1 a burst of added nodes is one scan", () =>
{
	const r = rig();
	r.flush();
	const a = el("a");
	const b = el("b");
	r.watch.add(a);
	r.watch.add(b, a);
	r.watch.add(a);
	assert.deepEqual([...r.f.jobs.values()].map((j) => j.ms), [250]);
	assert.deepEqual(r.flush(), ["a", "b", "ramp", "scanned"]);
	r.watch.add(b);
	assert.deepEqual(r.flush(), ["b", "ramp", "scanned"]);
});

test("B2 gone, row and own-pane nodes are skipped", () =>
{
	const r = rig();
	r.flush();
	const gone = el("gone");
	const own = el("own");
	const a = el("a");
	const child = el("child");
	const row = el("row");
	own.inside = true;
	row.inside = true;
	a.found.set(SCAN, [child, row]);
	r.watch.add(gone, own, a);
	gone.isConnected = false;
	assert.deepEqual(r.flush(), ["a", "child", "ramp", "scanned"]);
});

test("B3 only added elements are news", () =>
{
	const r = rig();
	r.flush();
	assert.deepEqual(r.watch.options, { childList: true, subtree: true });
	const text = el("text");
	text.nodeType = 3;
	r.watch.add(text);
	assert.equal(r.f.jobs.size, 0);
});

test("B4 a scan tags, classifies, ramps, then reports", () =>
{
	const r = rig();
	r.root.found.set(SCAN, [el("child")]);
	assert.equal(r.area.attrs.size, 0);
	assert.deepEqual(r.flush(), ["root", "child", "ramp", "scanned"]);
	assert.equal(r.area.attrs.get("data-tui-area"), "main-view");
});

test("B5 the structure is tagged", () =>
{
	const r = rig();
	const table = el("table");
	table.attrs.set("role", "presentation");
	const row = el("row");
	row.parentElement = table;
	const head = el("head");
	head.closest = () => row;
	const title = el("title");
	title.found.set("h1", [el("h1")]);
	const line = el("line");
	const text = el("text");
	text.children = [title, line];
	r.page.set(HEADS, [head]);
	r.page.set(TITLES, [text]);
	r.area.attrs.set("data-tui-area", "kept");
	r.scan.tag_structure();
	assert.equal(r.area.attrs.get("data-tui-area"), "kept");
	assert.equal(r.grid.attrs.get("data-tui-grid"), "");
	assert.equal(table.attrs.get("data-tui-thead"), "");
	assert.equal(title.attrs.has("data-tui-sub"), false);
	assert.equal(line.attrs.get("data-tui-sub"), "");
	line.found.set("h1", [el("h1")]);
	r.scan.tag_structure();
	assert.equal(line.attrs.has("data-tui-sub"), false);
});

test("B6 tag_grid tags the grid only, and only under .Root", () =>
{
	const r = rig();
	const outer = r.grid.parentElement;
	r.grid.parentElement = el("other");
	r.scan.tag_grid();
	assert.equal(r.grid.attrs.size, 0);
	r.grid.parentElement = outer;
	r.scan.tag_grid();
	assert.equal(r.grid.attrs.get("data-tui-grid"), "");
	assert.equal(r.area.attrs.size, 0);
});

test("B7 queue_root scans the root again", () =>
{
	const r = rig();
	r.flush();
	r.scan.queue_root();
	assert.deepEqual(r.flush(), ["root", "ramp", "scanned"]);
});

test("B8 dispose takes the tags off and stops watching", () =>
{
	const r = rig();
	const line = el("line");
	const text = el("text");
	text.children = [line];
	r.page.set(TITLES, [text]);
	r.scan.tag_structure();
	r.scan.dispose();
	for (const e of [r.area, r.grid, line])
		assert.equal(e.attrs.size, 0, e.name);
	assert.equal(r.watch.stopped, true);
});

test("B9 a child layout places has no area, in either order", () =>
{
	const scan_first = rig();
	scan_first.scan.tag_structure();
	scan_first.area.attrs.set("data-tui-overlay", "npv");
	scan_first.scan.tag_structure();
	const layout_first = rig();
	layout_first.area.attrs.set("data-tui-overlay", "npv");
	layout_first.scan.tag_structure();
	assert.equal(scan_first.area.attrs.has("data-tui-area"), false);
	assert.equal(layout_first.area.attrs.has("data-tui-area"), false);
});
