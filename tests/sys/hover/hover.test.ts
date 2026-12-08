// tests for sys/hover, one per contract behaviour (B1..B9), on a fake page:
// stylesheets as data, elements that know which selectors they match, and a
// breaker on a fake world (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { hover_make, HOVER_HAND } from "../../../sys/hover/index.ts";
import type {
	t_hover_el, t_hover_decl, t_hover_rule, t_hover_sheet, t_hover_world,
} from "../../../sys/hover/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

const ON = ":not([aria-checked=\"true\"])";

type t_el = t_hover_el
	& { attrs: Map<string, string>; name: string; matches: string[] };

// an element matching `selectors` (for closest), inside `parent`
function el(name: string, selectors: string[], parent: t_el | null = null)
	: t_el
{
	const attrs = new Map<string, string>();
	const self: t_el =
	{
		name, attrs, isConnected: true, parentElement: parent,
		matches: selectors,
		closest(sel)
		{
			const want = sel.split(",").map((s) => s.trim());
			for (let x: t_el | null = self; x; x = x.parentElement as t_el)
				if (want.some((w) => (x as t_el).matches.includes(w)))
					return x;
			return null;
		},
		contains(other)
		{
			for (let x: t_hover_el | null = other; x; x = x.parentElement)
				if (x === self)
					return true;
			return false;
		},
		setAttribute: (n, v) => void attrs.set(n, v),
		removeAttribute: (n) => void attrs.delete(n),
	};
	return self;
}

// declarations from { css-name: value }
function decl(props: Record<string, string>): t_hover_decl
{
	const get = (p: string): string => props[p] ?? "";
	return {
		getPropertyValue: get,
		opacity: get("opacity"), visibility: get("visibility"),
		display: get("display"), width: get("width"),
		maxWidth: get("max-width"), transform: get("transform"),
		scale: get("scale"), rotate: get("rotate"),
	};
}

function style(selector: string, props: Record<string, string>): t_hover_rule
{
	return { kind: "style", selector, style: decl(props) };
}

type t_page =
{
	sheets: t_hover_sheet[];
	found: Map<string, t_hover_el[]>;
	hidden: Set<t_hover_el>;
	css: string[];
	log: string[];
	head: ((added: boolean) => void)[];
	reduced: { on: boolean };
	doc: EventTarget;
	stats: [number, number][];
	now: { ms: number };
};

function page(): t_page
{
	return { sheets: [], found: new Map(), hidden: new Set(), css: [],
		log: [], head: [], reduced: { on: false }, doc: new EventTarget(),
		stats: [], now: { ms: 0 } };
}

function world_of(p: t_page): t_hover_world
{
	return {
		sheets: () => p.sheets,
		supports: (s) => !s.includes("BAD"),
		query: (s) =>
		{
			if (s.includes("THROW"))
				throw new Error("bad selector");
			return p.found.get(s) ?? [];
		},
		hidden_now: (e) => p.hidden.has(e),
		now_ms: () => p.now.ms,
		reduced_motion: () => p.reduced.on,
		write_css: (t) => void p.css.push(t),
		watch_head: (fn) =>
		{
			p.head.push(fn);
			return () => void p.log.push("unwatched");
		},
		is_sheet_link: (t) => t === p.doc,
		event_el: (e) => (e as Event & { el?: t_hover_el }).el ?? null,
		doc: p.doc,
		root: p.doc,
		clear_marks: () => void p.log.push("clear marks"),
		stop: () => void p.log.push("stop"),
		report_stats: (r, k) => void p.stats.push([r, k]),
	};
}

function sheet(rules: t_hover_rule[], reads?: { n: number }): t_hover_sheet
{
	return { key: {}, owned: false, rules: () =>
	{
		if (reads)
			reads.n++;
		return rules;
	} };
}

function rig(p: t_page)
{
	const f = fake_breaker_world();
	const brk = breaker_make(f.world, () => undefined);
	const hover = hover_make(brk, world_of(p), 180);
	const last = (): string => p.css[p.css.length - 1] ?? "";
	// run timers until none is left (they may set new ones)
	const settle = (): void =>
	{
		for (let i = 0; i < 5 && f.jobs.size; i++)
			f.fire_all();
	};
	return { f, brk, hover, last, settle };
}

// null: a target that is not an element
function point(p: t_page, target: t_hover_el | null): void
{
	const e = new Event("pointerover") as Event & { el?: t_hover_el };
	e.el = target ?? undefined;
	p.doc.dispatchEvent(e);
}

test("B1 a reveal of a target hidden at rest dissolves in and out", () =>
{
	const p = page();
	p.sheets.push(sheet([style(".row:hover .btn", { opacity: "1" }),
		style(".card:hover .tag", { visibility: "visible" })]));
	const btn = el("btn", []);
	p.found.set(".row .btn", [btn]);
	p.hidden.add(btn);
	p.found.set(".card .tag", [el("tag", [])]);
	const r = rig(p);
	r.settle();
	const css = r.last();
	assert.match(css, new RegExp(`\\.row:hover \\.btn${esc(ON)} \\{ animation: `
		+ "tui-dissolve-in var\\(--tui-dis\\) linear backwards"));
	assert.ok(css.includes(`.row[data-tui-leave] .btn${ON} { opacity: 1 `
		+ "!important;  pointer-events: none !important; animation: "
		+ "tui-dissolve-out var(--tui-dis) linear forwards"));
	assert.ok(!css.includes(".tag"), "visible at rest: not a reveal");
	assert.deepEqual(p.stats[p.stats.length - 1][0], 1);
});

function esc(s: string): string
{
	return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

test("B2 the host takes the rest of its compound; rejects", () =>
{
	const p = page();
	const rules = [
		".row:hover:not(.x) .btn",
		".a:hover .b:active", ".a:hover:has(.c) .b", ".a:hover::after",
		".os-scrollbar:hover .b", ".a:hover .BAD", ":hover .b",
	].map((s) => style(s, { opacity: "1" }));
	p.sheets.push(sheet(rules));
	const shown = new Map<string, t_hover_el>();
	for (const t of [".row:not(.x) .btn", ".a .b", ".a .BAD",
		".os-scrollbar .b", " .b"])
	{
		const e = el(t, []);
		shown.set(t, e);
		p.found.set(t, [e]);
		p.hidden.add(e);
	}
	const r = rig(p);
	r.settle();
	const css = r.last();
	assert.ok(css.includes(`.row:not(.x)[data-tui-leave] .btn${ON}`));
	assert.equal(p.stats[p.stats.length - 1][0], 1, "only the first");
});

test("B3 bumps are switched off; highlights get the selection colour", () =>
{
	const p = page();
	p.sheets.push(sheet([style(".k:hover", { transform: "scale(1.04)" }),
		style(".m:hover", { transform: "translateX(2px) scale(2)" }),
		style(".n:hover", { scale: "1" })]));
	const r = rig(p);
	r.settle();
	const css = r.last();
	assert.match(css, /\.k:hover,\n\[data-encore-id\^="button"\]/);
	assert.ok(!css.includes(".m:hover") && !css.includes(".n:hover"));
	assert.ok(css.includes("[data-testid=\"tracklist-row\"]:hover,\n"));
	assert.ok(css.includes("{ background-color: var(--tui-sel) !important;"));
	assert.equal(p.stats[p.stats.length - 1][1], 2, "the bump + the list");
});

test("B4 a target inside another of the same host: outer one only", () =>
{
	const p = page();
	p.sheets.push(sheet([style(".card:hover .pc", { opacity: "1" }),
		style(".card:hover .pc .pb", { opacity: "1" })]));
	const pc = el("pc", []);
	const pb = el("pb", [], pc);
	p.found.set(".card .pc", [pc]);
	p.found.set(".card .pc .pb", [pb]);
	p.hidden.add(pc);
	p.hidden.add(pb);
	const r = rig(p);
	r.settle();
	const css = r.last();
	assert.ok(css.includes(`.card:hover .pc${ON} { animation`));
	assert.ok(!css.includes(`.card:hover .pc .pb${ON} { animation`));
	assert.ok(css.includes(`.card[data-tui-leave] .pc .pb${ON} { opacity: 1 `
		+ "!important;  pointer-events: none !important;  }"));
});

test("B5 sheets: ours skipped, unreadable once, groups, the hand list", () =>
{
	const p = page();
	const reads = { n: 0 };
	let bad = 0;
	p.sheets.push({ key: {}, owned: true, rules: () =>
	{
		throw new Error("ours: never read");
	} });
	p.sheets.push({ key: {}, owned: false, rules: () =>
	{
		bad++;
		throw new Error("cross-origin");
	} });
	p.sheets.push(sheet([
		{ kind: "group", skip: true, rules: () =>
		{
			throw new Error("skipped: never entered");
		} },
		{ kind: "group", skip: false,
			rules: () => [style(".g:hover .t", { opacity: "1" })] },
	], reads));
	const t = el("t", []);
	p.found.set(".g .t", [t]);
	p.hidden.add(t);
	const [hand_sel] = HOVER_HAND[2];
	const more = el("more", []);
	p.found.set(hand_sel.replace(":hover", ""), [more]);
	p.hidden.add(more);
	const r = rig(p);
	r.settle();
	p.head[0](true);
	r.settle();
	assert.equal(bad, 1);
	assert.equal(reads.n, 1);
	assert.ok(r.last().includes(`.g:hover .t${ON}`));
	assert.ok(r.last().includes(`${hand_sel}${ON}`));
});

test("B6 decided stays decided until navigated; probe_soon when due", () =>
{
	const p = page();
	p.sheets.push(sheet([style(".r:hover .x", { opacity: "1" })]));
	const x = el("x", []);
	const r = rig(p);
	r.settle();
	p.found.set(".r .x", [x]);
	p.now.ms += 2000;
	r.hover.probe_soon();
	r.settle();
	assert.ok(!r.last().includes(".r:hover"), "found, not hidden: no");
	p.hidden.add(x);
	p.now.ms += 2000;
	r.hover.probe_soon();
	r.settle();
	assert.ok(!r.last().includes(".r:hover"), "no stays no");
	r.hover.navigated();
	const [job] = [...r.f.jobs.values()];
	assert.equal(job.ms, 900);
	r.settle();
	assert.ok(r.last().includes(`.r:hover .x${ON}`));
	r.hover.probe_soon();
	assert.equal(r.f.jobs.size, 0, "not dirty, not 1500 ms old: no probe");
	p.now.ms += 1501;
	r.hover.probe_soon();
	assert.equal([...r.f.jobs.values()][0].ms, 300, "1500 ms old: due");
});

test("B7 a host left is marked for duration + 20 ms; back unmarks", () =>
{
	const p = page();
	p.sheets.push(sheet([style(".row:hover .btn", { opacity: "1" })]));
	const row = el("row", [".row"]);
	const btn = el("btn", [], row);
	p.found.set(".row .btn", [btn]);
	p.hidden.add(btn);
	const r = rig(p);
	r.settle();
	point(p, btn);
	point(p, null);
	assert.ok(!row.attrs.has("data-tui-leave"), "not an element");
	point(p, el("out", []));
	assert.equal(row.attrs.get("data-tui-leave"), "");
	const [job] = [...r.f.jobs.values()];
	assert.equal(job.ms, 200);
	point(p, btn);
	assert.ok(!row.attrs.has("data-tui-leave"), "back: unmarked at once");
	point(p, el("out", []));
	r.settle();
	assert.ok(!row.attrs.has("data-tui-leave"), "unmarked when over");
	p.reduced.on = true;
	point(p, btn);
	point(p, el("out", []));
	assert.ok(!row.attrs.has("data-tui-leave"));
});

test("B8 dispose lets go of every host and takes the sheet off", () =>
{
	const p = page();
	p.sheets.push(sheet([style(".row:hover .btn", { opacity: "1" })]));
	const row = el("row", [".row"]);
	const btn = el("btn", [], row);
	p.found.set(".row .btn", [btn]);
	p.hidden.add(btn);
	const r = rig(p);
	r.settle();
	point(p, btn);
	point(p, el("out", []));
	r.hover.dispose();
	assert.ok(!row.attrs.has("data-tui-leave"));
	assert.deepEqual(p.log, ["unwatched", "clear marks", "stop"]);
});

test("B9 a new sheet reads again in 400 ms; head changes count", () =>
{
	const p = page();
	const r = rig(p);
	r.settle();
	p.sheets.push(sheet([style(".n:hover .m", { opacity: "1" })]));
	const m = el("m", []);
	p.found.set(".n .m", [m]);
	p.hidden.add(m);
	p.head[0](false);
	assert.equal(r.f.jobs.size, 0, "not a sheet: nothing");
	p.head[0](true);
	assert.equal([...r.f.jobs.values()][0].ms, 400);
	r.settle();
	const load = new Event("load");
	p.doc.dispatchEvent(load);
	assert.equal(r.f.jobs.size, 1, "a <link> loaded (see is_sheet_link)");
	r.settle();
	assert.ok(r.last().includes(".n:hover .m"));
	for (let i = 0; i < 301; i++)
		p.head[0](false);
	assert.ok(r.brk.is_dead(), "each head change is one call");
});
