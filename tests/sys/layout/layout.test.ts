// tests for sys/layout, one per contract behaviour (B1..B20), on a fake root
// grid, fake storage and a breaker on a fake world (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { layout_make } from "../../../sys/layout/index.ts";
import type {
	t_layout_el, t_layout_world,
} from "../../../sys/layout/index.ts";
import { LAYOUT_DEFAULT } from "../../../core/layout/index.ts";
import type { t_tree } from "../../../core/layout/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

type t_el = t_layout_el &
{
	attrs: Map<string, string>;
	kids: t_el[];
	up: t_el | null;
	area: string;
	vars: Map<string, string>;
};

function el(id = "", area = ""): t_el
{
	const attrs = new Map<string, string>();
	const vars = new Map<string, string>();
	const to_attr = (key: string): string => "data-"
		+ key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
	const dataset = new Proxy({} as { [key: string]: string | undefined },
	{
		get: (_, k: string) => attrs.get(to_attr(k)),
		set: (_, k: string, v: string) =>
		{
			attrs.set(to_attr(k), v);
			return true;
		},
		deleteProperty: (_, k: string) =>
		{
			attrs.delete(to_attr(k));
			return true;
		},
	});
	const self: t_el =
	{
		id, attrs, vars, area, kids: [], up: null, dataset,
		isConnected: true,
		get parentElement() { return self.up; },
		get children() { return self.kids; },
		classList: { add: () => undefined, remove: () => undefined },
		style: {
			getPropertyValue: (n) => vars.get(n) ?? "",
			removeProperty: (n) => vars.delete(n),
		},
		hasAttribute: (n) => attrs.has(n),
		getAttribute: (n) => attrs.get(n) ?? null,
		setAttribute: (n, v) => void attrs.set(n, v),
		removeAttribute: (n) => void attrs.delete(n),
		toggleAttribute: (n, on) =>
		{
			if (on)
				attrs.set(n, "");
			else
				attrs.delete(n);
		},
	};
	return self;
}

function put(parent: t_el, child: t_el): t_el
{
	parent.kids.push(child);
	child.up = parent;
	return child;
}

type t_rig_opts =
	{ layout?: string; sizes?: string; tagged?: boolean; npv?: string };

function rig(opts: t_rig_opts = {})
{
	const grid = el();
	if (opts.tagged !== false)
		grid.attrs.set("data-tui-grid", "");
	const root = el();
	put(grid, el("global-nav-bar", "top-bar"));
	const lib = put(grid, el("Desktop_LeftSidebar_Id", "left-sidebar"));
	const main = put(grid, el("main-view", "main-view"));
	const right = put(grid, el("", "right-sidebar"));
	const player = put(grid, el("", "now-playing-bar"));
	const pane = put(grid, el("tui-hud", "tui-hud"));
	const lyrics = put(grid, el("lyrics-cinema", "main-view / main-view"));
	const view = put(grid, el("", "left-sidebar / left-sidebar"));
	view.dataset.tuiArea = "left-sidebar / left-sidebar";
	const toast = put(grid, el("", "now-playing-bar / right-sidebar"));
	const store = new Map<string, string>();
	if (opts.layout !== undefined)
		store.set("layout", opts.layout);
	if (opts.sizes !== undefined)
		store.set("sizes", opts.sizes);
	if (opts.npv !== undefined)
		store.set("npv", opts.npv);
	// Spotify's expand button, and how often a name was saved
	const button = { there: true, pressed: 0 };
	const saves: string[] = [];
	const hud = { up: true };
	const css: string[] = [];
	const log: string[] = [];
	const faded: t_layout_el[] = [];
	let on_root: (names: readonly string[]) => void = () => undefined;
	// the glides asked for; `held` keeps their changes back until `land`
	const glides: (() => void)[] = [];
	const glide = { held: false, count: 0 };
	const world: t_layout_world =
	{
		grid: () => grid,
		pane,
		hud_up: () => hud.up,
		by_id: (id) => grid.kids.find((k) => k.id === id) ?? null,
		grid_area: (e) => (e as t_el).area,
		root,
		watch_root: (fn) =>
		{
			on_root = fn;
			return () => void log.push("unwatched");
		},
		load: (n) => store.get(n) ?? null,
		expand_npv: () =>
		{
			if (button.there)
				button.pressed++;
			return button.there;
		},
		save: (n, text) =>
		{
			saves.push(n);
			if (text === null)
				store.delete(n);
			else
				store.set(n, text);
		},
		write_css: (t) => void css.push(t),
		drop_css: () => void log.push("drop css"),
		gone: () => grid.kids.filter((k) => k.hasAttribute("data-tui-gone")),
		npv_changed: () => void log.push("npv"),
		applied: () => void log.push("applied"),
		sized: () => undefined,
		glide: (change) =>
		{
			glide.count++;
			if (glide.held)
				glides.push(change);
			else
				change();
		},
	};
	const f = fake_breaker_world();
	const brk = breaker_make(f.world, () => undefined);
	const land = (): void => glides.splice(0).forEach((change) => change());
	const layout = layout_make(brk, world,
		{ play: (e) => void faded.push(e as t_layout_el),
			end: () => undefined, dispose: () => undefined });
	const sheet = (): string => css.at(-1) ?? "";
	const npv = (on: boolean): void =>
	{
		root.toggleAttribute("data-cinema-npv-postenter", on);
	};
	const mutate = (...names: string[]): void => on_root(names);
	return { layout, grid, root, lib, main, right, player, pane, lyrics,
		view, toast, store, hud, css, log, faded, f, sheet, npv, mutate,
		button, saves, glide, land, brk };
}

// the library as a strip on top, the rest side by side over the player
const STRIP: t_tree = { d: "v", a: { d: "v", a: "lib",
	b: { d: "h", a: "main", b: { d: "h", a: "hud", b: "right" } } },
	b: "player" };

test("B1 a bad saved tree or sizes fall back", () =>
{
	for (const bad of ["{oops", "null", "\"lib\"", "{\"d\":\"h\"}"])
	{
		const r = rig({ layout: bad, sizes: bad });
		assert.deepEqual(r.layout.tree(), LAYOUT_DEFAULT);
		assert.deepEqual(r.layout.sizes(), { w: {}, h: {} });
	}
	const r = rig({ layout: JSON.stringify(STRIP) });
	assert.deepEqual(r.layout.tree(), STRIP);
});

test("B2 the default is not stored, an invalid tree is ignored", () =>
{
	const r = rig();
	r.layout.set_tree(STRIP);
	assert.equal(r.store.get("layout"), JSON.stringify(STRIP));
	r.layout.set_tree("lib");
	assert.deepEqual(r.layout.tree(), STRIP);
	r.layout.set_tree(LAYOUT_DEFAULT);
	assert.equal(r.store.has("layout"), false);
});

test("B3 nothing before the grid is tagged", () =>
{
	const r = rig({ tagged: false });
	r.layout.apply();
	assert.deepEqual(r.css, []);
	assert.deepEqual(r.log, []);
});

test("B4 a pane that is not there is left out", () =>
{
	const r = rig();
	r.hud.up = false;
	r.right.up = null;
	r.grid.kids.splice(r.grid.kids.indexOf(r.right), 1);
	r.layout.apply();
	assert.match(r.sheet(), /main-view/);
	assert.doesNotMatch(r.sheet(), /right-sidebar|tui-hud/);
	assert.equal(r.layout.host_of("right"), null);
});

test("B5 orientation, the mini library, the HUD's fill", () =>
{
	const r = rig({ layout: JSON.stringify(STRIP) });
	r.lib.vars.set("--left-sidebar-width", "72px");
	r.layout.apply();
	assert.equal(r.lib.dataset.tuiOrient, "row");
	assert.equal(r.right.dataset.tuiOrient, "col");
	assert.ok(r.lib.hasAttribute("data-tui-mini"));
	assert.equal(r.layout.last_grid()?.box.lib?.o, "row");
	r.lib.vars.set("--left-sidebar-width", "300px");
	r.layout.apply();
	assert.ok(!r.lib.hasAttribute("data-tui-mini"));
	const filled = r.layout.last_grid()?.rowT
		.some((t) => t.filled && t.owner === "hud");
	assert.equal(r.pane.hasAttribute("data-tui-fill"), filled);
});

test("B6 overlays are tagged only off the default", () =>
{
	const d = rig();
	d.layout.apply();
	assert.ok(!d.toast.hasAttribute("data-tui-overlay"));
	assert.doesNotMatch(d.sheet(), /data-tui-overlay/);
	const r = rig({ layout: JSON.stringify(STRIP) });
	r.layout.apply();
	assert.equal(r.lyrics.getAttribute("data-tui-overlay"), "main");
	assert.equal(r.view.getAttribute("data-tui-overlay"), "npv");
	assert.equal(r.toast.getAttribute("data-tui-overlay"), "all");
	assert.match(r.sheet(), /\[data-tui-overlay="main"\] \{ grid-area:/);
	assert.ok(!r.main.hasAttribute("data-tui-overlay"));
});

test("B6 bug: a takeover framed before it was tagged is still placed", () =>
{
	const r = rig({ layout: JSON.stringify(STRIP) });
	// frames found the view and the lyrics screen first
	r.view.setAttribute("data-tui-pane", "3");
	r.lyrics.setAttribute("data-tui-pane", "2");
	r.toast.setAttribute("data-tui-pane", "5");
	r.npv(true);
	r.layout.apply();
	assert.equal(r.view.getAttribute("data-tui-overlay"), "npv");
	assert.equal(r.lyrics.getAttribute("data-tui-overlay"), "main");
	assert.ok(!r.toast.hasAttribute("data-tui-overlay"), "a pane is none");
});

test("B7 the expanded view stages, hides what it covers, gives back", () =>
{
	const r = rig({ layout: JSON.stringify(STRIP) });
	r.layout.apply();
	const closed = r.sheet();
	r.log.length = 0;
	r.npv(true);
	assert.equal(r.layout.npv_takeover(), r.view);
	r.layout.apply();
	assert.notEqual(r.sheet(), closed);
	for (const host of [r.lib, r.main, r.right])
		assert.ok(host.hasAttribute("data-tui-gone"));
	for (const host of [r.pane, r.player])
		assert.ok(!host.hasAttribute("data-tui-gone"));
	assert.deepEqual(r.faded, [r.view]);
	assert.ok(r.log.includes("npv"));
	r.faded.length = 0;
	r.npv(false);
	r.layout.apply();
	assert.ok(!r.lib.hasAttribute("data-tui-gone"));
	const back = [r.lib, r.main, r.right];
	assert.equal(r.faded.length, back.length);
	assert.ok(back.every((host) => r.faded.includes(host)));
	assert.equal(r.sheet(), closed);
	assert.equal(r.store.get("layout"), JSON.stringify(STRIP));
});

test("B8 the same grid writes nothing, applied still runs", () =>
{
	const r = rig();
	r.layout.apply();
	r.layout.apply();
	assert.equal(r.css.length, 1);
	assert.deepEqual(r.log, ["applied", "applied"]);
});

test("B9 cinema attributes and check_npv lay out next frame", () =>
{
	const r = rig();
	r.mutate("class");
	r.layout.check_npv();
	assert.equal(r.f.jobs.size, 0);
	r.mutate("data-cinema-npv-preenter");
	r.mutate("data-transition");
	assert.equal(r.f.jobs.size, 1);
	r.f.fire_all();
	assert.equal(r.css.length, 1);
	r.npv(true);
	r.layout.check_npv();
	assert.equal(r.f.jobs.size, 1);
});

test("B10 pinned sizes: used, saved on request, removed when empty", () =>
{
	const r = rig({ layout: JSON.stringify(STRIP) });
	r.layout.pin_size("h", "lib:row", 153);
	assert.equal(r.store.has("sizes"), false);
	r.f.fire_all();
	assert.match(r.sheet(), /153px/);
	r.layout.save_sizes();
	assert.equal(r.store.get("sizes"),
		"{\"w\":{},\"h\":{\"lib:row\":153}}");
	r.layout.drop_size("h", "lib:row");
	assert.equal(r.store.has("sizes"), false);
});

test("B11 dispose takes everything off", () =>
{
	const r = rig({ layout: JSON.stringify(STRIP) });
	r.lib.vars.set("--left-sidebar-width", "72px");
	r.root.vars.set("--tui-hud-h", "300px");
	r.root.vars.set("--tui-player-w", "300px");
	r.npv(true);
	r.layout.apply();
	r.layout.dispose();
	for (const e of r.grid.kids)
	{
		const left = [...e.attrs.keys()].filter((k) =>
			/overlay|gone|orient|mini/.test(k));
		assert.deepEqual(left, []);
	}
	assert.deepEqual([...r.root.vars.keys()], []);
	assert.ok(r.log.includes("drop css") && r.log.includes("unwatched"));
});

test("B12 only sound sizes under known keys are read", () =>
{
	const saved = "{\"w\":{\"lib:col\":200,\"main:col\":\"90\","
		+ "\"right:col\":-5,\"hud:col\":0,\"player:col\":1e999,"
		+ "\"lib:up\":10,\"nobody:col\":10,\"__proto__\":10},"
		+ "\"h\":{\"lib:row\":100,\"main:row\":null},\"z\":{}}";
	const r = rig({ sizes: saved });
	assert.deepEqual(r.layout.sizes(),
		{ w: { "lib:col": 200 }, h: { "lib:row": 100 } });
	for (const odd of ["{\"w\":5,\"h\":\"abc\"}", "[1]", "7"])
	{
		assert.deepEqual(rig({ sizes: odd }).layout.sizes(),
			{ w: {}, h: {} });
	}
});

test("B13 the open view leaves the border labels whole", () =>
{
	for (const opts of [{}, { layout: JSON.stringify(STRIP) }])
	{
		const r = rig(opts);
		r.layout.apply();
		assert.doesNotMatch(r.sheet(),
			/outline: 0|pane="3"\] \{ overflow-clip/);
		r.npv(true);
		r.layout.apply();
		assert.match(r.sheet(), /outline: 0 !important/);
		assert.match(r.sheet(), /overflow-clip-margin: 6px !important/);
		r.npv(false);
		r.layout.apply();
		assert.doesNotMatch(r.sheet(),
			/outline: 0|pane="3"\] \{ overflow-clip/);
	}
});

test("B14 back on the default, the overlay tags come off", () =>
{
	const r = rig({ layout: JSON.stringify(STRIP) });
	const tags = (): number => [r.lyrics, r.view, r.toast]
		.filter((e) => e.hasAttribute("data-tui-overlay")).length;
	r.layout.apply();
	assert.equal(tags(), 3);
	r.layout.set_tree(LAYOUT_DEFAULT);
	assert.equal(tags(), 0);
	r.layout.set_tree(STRIP);
	delete r.view.dataset.tuiArea;
	r.npv(true);
	r.layout.apply();
	r.layout.set_tree(LAYOUT_DEFAULT);
	assert.equal(r.layout.npv_takeover(), r.view);
	r.npv(false);
	r.layout.apply();
	assert.equal(tags(), 0);
});

test("B13 on the default the covered panes' frames are hidden", () =>
{
	const hidden = /"right-sidebar"\]\) > \.tui-frame \{ visibility: hidden/;
	const d = rig();
	d.npv(true);
	d.layout.apply();
	assert.match(d.sheet(), hidden);
	const r = rig({ layout: JSON.stringify(STRIP) });
	r.npv(true);
	r.layout.apply();
	assert.doesNotMatch(r.sheet(), hidden);
});

test("B13 off the default the lyrics screen's labels are not clipped", () =>
{
	const rule = /overlay="main"\] \{ overflow-clip-margin: 6px !important/;
	const r = rig({ layout: JSON.stringify(STRIP) });
	r.layout.apply();
	assert.match(r.sheet(), rule);
	const d = rig();
	d.layout.apply();
	assert.doesNotMatch(d.sheet(), rule);
});

test("B15 the view's being up is saved, only when it changes", () =>
{
	const r = rig();
	r.layout.apply();
	r.npv(true);
	r.layout.apply();
	r.layout.apply();
	assert.equal(r.store.get("npv"), "1");
	r.npv(false);
	r.layout.apply();
	r.layout.apply();
	assert.equal(r.store.has("npv"), false);
	assert.deepEqual(r.saves.filter((n) => n === "npv"), ["npv", "npv"]);
});

test("B16 a view saved as up is opened once, when its button comes", () =>
{
	const r = rig({ npv: "1" });
	r.button.there = false;
	r.layout.apply();
	r.f.fire_all();
	assert.equal(r.store.get("npv"), "1", "not up yet is not closed");
	r.button.there = true;
	r.f.fire_all();
	assert.equal(r.button.pressed, 1);
	r.f.fire_all();
	assert.equal(r.button.pressed, 1);
	assert.equal(r.f.jobs.size, 0);
});

test("B16 nothing saved, or already up: the button is left alone", () =>
{
	const none = rig();
	assert.equal(none.f.jobs.size, 0);
	const up = rig({ npv: "1" });
	up.npv(true);
	up.f.fire_all();
	assert.equal(up.button.pressed, 0);
	assert.equal(up.f.jobs.size, 0);
});

test("B17 no button in 10 s: given up", () =>
{
	const r = rig({ npv: "1" });
	r.button.there = false;
	let looks = 0;
	while (r.f.jobs.size && looks < 100)
	{
		assert.deepEqual([...r.f.jobs.values()].map((j) => j.ms), [250]);
		r.f.fire_all();
		looks++;
	}
	assert.equal(looks, 40);
	assert.equal(r.button.pressed, 0);
});

test("B18 bug: no border between the panes the open view covers", () =>
{
	const r = rig({ layout: JSON.stringify(STRIP) });
	const cells = (): Set<string | undefined> =>
	{
		const g = r.layout.last_grid()!;
		const held = new Set<string | undefined>();
		for (let j = 0; j < g.rowT.length; j++)
		{
			for (let i = 0; i < g.colT.length; i++)
				held.add(g.cellAt(i, j));
		}
		return held;
	};
	r.layout.apply();
	assert.deepEqual([...cells()].sort(),
		["hud", "lib", "main", "player", "right"]);
	r.npv(true);
	r.layout.apply();
	assert.deepEqual([...cells()].sort(), ["hud", "player", "right"]);
	r.npv(false);
	r.layout.apply();
	assert.equal(cells().size, 5);
});

test("B19 another arrangement glides; the same one, or under the view, not",
	() =>
{
	const r = rig();
	// STRIP as another value
	const twin: t_tree = JSON.parse(JSON.stringify(STRIP));

	/* 1. another arrangement: stored and applied inside the glide */
	r.layout.apply();
	r.glide.held = true;
	r.layout.set_tree(STRIP);
	assert.equal(r.glide.count, 1);
	assert.equal(r.layout.tree(), LAYOUT_DEFAULT);
	assert.equal(r.store.has("layout"), false);
	const before = r.css.length;
	r.land();
	assert.equal(r.layout.tree(), STRIP);
	assert.equal(r.store.get("layout"), JSON.stringify(STRIP));
	assert.equal(r.css.length, before + 1);

	/* 2. the same arrangement again: at once */
	r.layout.set_tree(twin);
	assert.equal(r.glide.count, 1);
	assert.equal(r.layout.tree(), twin);

	/* 3. while the expanded view is up: at once */
	r.npv(true);
	r.layout.apply();
	r.layout.set_tree(LAYOUT_DEFAULT);
	assert.equal(r.glide.count, 1);
	assert.equal(r.layout.tree(), LAYOUT_DEFAULT);

	/* 4. disposed before it lands: nothing */
	r.npv(false);
	r.layout.apply();
	r.layout.set_tree(STRIP);
	assert.equal(r.glide.count, 2);
	r.brk.dispose();
	r.land();
	assert.equal(r.layout.tree(), LAYOUT_DEFAULT);
	assert.equal(r.store.has("layout"), false);
});

test("B20 the grid is marked while a takeover is framed; no :has()", () =>
{
	const r = rig({ layout: JSON.stringify(STRIP) });
	r.layout.apply();
	assert.ok(!r.grid.hasAttribute("data-tui-taken"));
	assert.doesNotMatch(r.sheet(), /:has\(/);
	assert.match(r.sheet(), /\[data-tui-grid\]\[data-tui-taken\] > /);
	// frames gives the view a pane's frame: marked at the next look
	r.view.setAttribute("data-tui-pane", "3");
	r.layout.mark_taken();
	assert.ok(r.grid.hasAttribute("data-tui-taken"));
	// a pane that is no overlay does not count
	r.view.removeAttribute("data-tui-pane");
	r.main.setAttribute("data-tui-pane", "2");
	r.layout.apply();
	assert.ok(!r.grid.hasAttribute("data-tui-taken"));
	// dispose takes the mark off
	r.view.setAttribute("data-tui-pane", "3");
	r.layout.mark_taken();
	r.layout.dispose();
	assert.ok(!r.grid.hasAttribute("data-tui-taken"));
});
