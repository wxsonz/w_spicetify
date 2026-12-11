// tests for sys/paint, one per contract behaviour (B1..B10), on a fake page:
// elements with computed styles given as data, a style watcher that queues
// every write as the real one does, and a breaker on a fake world (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { paint_make } from "../../../sys/paint/index.ts";
import type {
	t_paint_el, t_paint_world, t_paint_computed,
} from "../../../sys/paint/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

// as computed style prints them
const DOWN = "linear-gradient(rgba(0, 0, 0, 0.6) 0%, rgb(18, 18, 18) 100%)";
const PAGE = "rgb(18, 18, 18)";
const CLEAR = "rgba(0, 0, 0, 0)";

type t_el = t_paint_el &
{
	props: Map<string, string>;
	kids: t_el[];
	up: t_el | null;
	found: Map<string, t_el[]>;
	css: { -readonly [K in keyof t_paint_computed]: string };
	inline: string;
	rect: { top: number; bottom: number; width: number; height: number };
	live: boolean;
};

type t_page =
{
	main: t_el | null;
	watched: Set<t_paint_el>;
	queue: t_paint_el[];
	deliver: () => void;
	log: string[];
	reads: t_paint_el[];
};

function el(page: t_page, css: Partial<t_el["css"]> = {}): t_el
{
	const props = new Map<string, string>();
	const touch = (): void =>
	{
		if (page.watched.has(self))
			page.queue.push(self);
	};
	const raw: { [key: string]: string } = {};
	const dataset = new Proxy(raw,
	{
		set: (o, k: string, v: string) =>
		{
			o[k] = v;
			return true;
		},
	});
	const self: t_el =
	{
		props, kids: [], up: null, found: new Map(), inline: "", live: true,
		css: { backgroundImage: "none", backgroundColor: CLEAR,
			position: "relative", content: "none", ...css },
		rect: { top: 0, bottom: 200, width: 800, height: 200 },
		get isConnected() { return self.live; },
		get parentElement() { return self.up; },
		get children() { return self.kids; },
		dataset,
		style: {
			get backgroundColor() { return self.inline; },
			getPropertyValue: (n) => props.get(n) ?? "",
			setProperty: (n, v) =>
			{
				props.set(n, v);
				touch();
			},
			removeProperty: (n) =>
			{
				props.delete(n);
				touch();
			},
		},
		hasAttribute: (n) =>
			(n === "data-tui-d2" && "tuiD2" in raw)
			|| (n === "data-tui-dith" && "tuiDith" in raw),
		contains: (o) => o === self || self.kids.some((k) => k.contains(o)),
		querySelector: (s) => self.found.get(s)?.[0] ?? null,
		querySelectorAll: (s) => self.found.get(s) ?? [],
		getBoundingClientRect: () => self.rect,
	};
	return self;
}

function rig()
{
	let on_style: (els: readonly t_paint_el[]) => void = () => undefined;
	const page: t_page =
	{
		main: null, watched: new Set(), queue: [], log: [], reads: [],
		deliver: () =>
		{
			const records = page.queue.splice(0);
			if (records.length)
				on_style(records);
		},
	};
	const world: t_paint_world =
	{
		computed: (e, pseudo) =>
		{
			if (!pseudo)
				page.reads.push(e);
			return (e as t_el).css;
		},
		main_view: () => page.main,
		watch_styles: (fn) =>
		{
			on_style = fn;
			return {
				observe: (e) => void page.watched.add(e),
				forget: () => void page.queue.splice(0),
				stop: () => void page.log.push("stop"),
			};
		},
		dot_px: 2,
		count: (k) => void page.log.push(k),
		after_redo: () => void page.log.push("after_redo"),
	};
	const f = fake_breaker_world();
	const paint = paint_make(breaker_make(f.world, () => undefined), world);
	// Spotify writes an element's style, and the frame that follows runs
	const rewrite = (e: t_el, inline: string): void =>
	{
		e.inline = inline;
		page.queue.push(e);
		page.deliver();
	};
	return { page, paint, f, rewrite };
}

test("B1 a rewrite recolours what is known, classifies the rest", () =>
{
	const r = rig();
	const known = el(r.page, { backgroundImage: DOWN });
	const flat = el(r.page, { backgroundImage: DOWN, position: "static" });
	const gone = el(r.page, { backgroundImage: DOWN });
	for (const e of [known, flat, gone])
		r.paint.classify(e);
	r.page.reads.length = 0;
	r.page.log.length = 0;
	r.rewrite(known, "rgb(200, 0, 0)");
	r.rewrite(flat, "rgb(200, 0, 0)");
	r.rewrite(gone, "rgb(200, 0, 0)");
	gone.live = false;
	assert.equal(r.f.jobs.size, 1, "one frame per batch");
	r.f.fire_all();
	assert.deepEqual(r.page.log, ["fast", "full", "ramp", "after_redo"]);
	assert.deepEqual(r.page.reads, [flat], "fast: no computed style");
	assert.equal(known.props.get("--tui-dbg"), "rgba(18,18,18,1)");
	assert.equal(known.props.get("--tui-dot"), "rgba(80,0,0,1)");
});

test("B2 our own writes are not news", () =>
{
	const r = rig();
	const a = el(r.page, { backgroundImage: DOWN });
	r.paint.classify(a);
	r.paint.navigated();
	r.paint.classify(a);
	r.page.deliver();
	assert.equal(r.f.jobs.size, 0);
});

// an entity page: header (fill + overlay) and the band under it
function entity(r: ReturnType<typeof rig>)
{
	const main = el(r.page, { backgroundColor: PAGE });
	const head = el(r.page);
	const fill = el(r.page, { position: "absolute" });
	const overlay = el(r.page,
		{ position: "absolute", backgroundImage: DOWN });
	const band = el(r.page,
		{ position: "absolute", backgroundImage: DOWN });
	head.rect = { top: 0, bottom: 300, width: 800, height: 300 };
	fill.rect = head.rect;
	fill.inline = "rgb(120, 20, 20)";
	band.rect = { top: 300, bottom: 500, width: 800, height: 200 };
	head.kids = [fill, overlay];
	main.found.set("[data-testid=\"entity-header\"]", [head]);
	main.found.set("main [data-tui-d2]", [band]);
	r.page.main = main;
	r.paint.classify(overlay);
	r.paint.classify(band);
	return { main, head, fill, overlay, band };
}

test("B3 a ramp piece is never a plain gradient again", () =>
{
	const r = rig();
	const e = entity(r);
	r.paint.ramp();
	const dot = e.band.props.get("--tui-dot");
	r.paint.navigated();
	r.page.reads.length = 0;
	r.paint.classify(e.band);
	assert.deepEqual(r.page.reads, []);
	r.rewrite(e.band, "rgb(1, 2, 3)");
	r.f.fire_all();
	assert.equal(e.band.props.get("--tui-dot"), dot);
});

test("B4 dispose takes everything off and stops watching", () =>
{
	const r = rig();
	const a = el(r.page, { backgroundImage: DOWN });
	const b = el(r.page, { backgroundImage: DOWN, position: "static" });
	const e = entity(r);
	r.paint.classify(a);
	r.paint.classify(b);
	r.paint.ramp();
	r.paint.dispose();
	for (const x of [a, b, e.fill, e.overlay, e.band])
	{
		assert.deepEqual([...x.props.keys()], []);
		assert.deepEqual(Object.keys(x.dataset), []);
	}
	assert.equal(r.page.log.at(-1), "stop");
});

test("B5 which form a gradient takes", () =>
{
	const r = rig();
	const photo = "url(\"https://i.scdn.co/image/ab\")";
	const shaded = el(r.page, { backgroundImage: DOWN });
	shaded.up = el(r.page);
	shaded.up.found.set(":scope > [data-testid=\"background-image\"]",
		[el(r.page)]);
	const low = el(r.page, { backgroundImage: DOWN });
	low.rect = { top: 0, bottom: 31, width: 800, height: 31 };
	const side = el(r.page, { backgroundImage:
		"linear-gradient(90deg, rgb(0, 0, 0), rgb(1, 1, 1))" });
	const pictured = el(r.page, { backgroundImage: `${DOWN}, ${photo}` });
	const two = el(r.page, { backgroundImage: DOWN });
	const flat = el(r.page, { backgroundImage: DOWN, position: "static" });
	const before = el(r.page, { backgroundImage: DOWN, content: "\"x\"" });
	const plain = el(r.page);
	for (const x of [shaded, low, side, pictured, two, flat, before, plain])
		r.paint.classify(x);
	assert.equal(two.dataset.tuiD2, "rise");
	assert.equal(two.props.get("--tui-dimg"), undefined);
	for (const x of [flat, before])
	{
		assert.equal(x.dataset.tuiDith, "");
		assert.match(x.props.get("--tui-dimg") ?? "", /^url\("data:image\/svg/);
	}
	for (const x of [shaded, low, side])
		assert.equal(x.props.get("--tui-dimg"), "none");
	assert.equal(pictured.props.get("--tui-dimg"), photo);
	assert.equal(plain.props.size, 0);
});

test("B6 once until navigated; a gradient gone takes ours off", () =>
{
	const r = rig();
	const a = el(r.page, { backgroundImage: DOWN });
	r.paint.classify(a);
	a.css.backgroundImage = "none";
	r.paint.classify(a);
	assert.equal(a.dataset.tuiD2, "rise", "seen");
	r.paint.navigated();
	r.paint.classify(a);
	assert.deepEqual([...a.props.keys()], []);
	assert.deepEqual(Object.keys(a.dataset), []);
});

test("B7 header and band are one ramp", () =>
{
	const r = rig();
	const e = entity(r);
	r.paint.ramp();
	assert.equal(e.fill.props.get("--tui-dot"), "rgba(120,20,20,1)");
	assert.equal(e.fill.props.get("--tui-dbg"), e.band.props.get("--tui-dot"));
	assert.equal(e.band.props.get("--tui-dbg"), "rgba(18,18,18,1)");
	assert.equal(e.overlay.props.get("--tui-dot"), "rgba(0,0,0,0)");
	// the colour itself, not CSS text (the page tint parses it)
	assert.equal(String(r.paint.fill_of(e.fill)), "120,20,20,1");
});

test("B8 under a photo the band starts at the 70 % tint", () =>
{
	const r = rig();
	const main = el(r.page, { backgroundColor: PAGE });
	const photo = el(r.page);
	photo.up = el(r.page);
	const shade = el(r.page);
	shade.rect = { top: 0, bottom: 300, width: 800, height: 300 };
	photo.up.found.set(":scope > [data-tui-dith]", [shade]);
	const band = el(r.page,
		{ position: "absolute", backgroundImage: DOWN });
	band.rect = { top: 301, bottom: 500, width: 800, height: 199 };
	band.inline = "rgb(118, 18, 18)";
	main.found.set("[data-testid=\"background-image\"]", [photo]);
	main.found.set("main [data-tui-d2]", [band]);
	r.page.main = main;
	r.paint.classify(band);
	r.paint.ramp();
	assert.equal(band.props.get("--tui-dot"), "rgba(88,18,18,1)");
});

test("B9 a piece that left the ramp is a plain gradient again", () =>
{
	const r = rig();
	const e = entity(r);
	r.paint.ramp();
	r.page.main = el(r.page);
	r.paint.ramp();
	assert.equal(e.band.dataset.tuiD2, "rise");
});

test("B10 what left the page is let go, and classified afresh if back", () =>
{
	const r = rig();
	const a = el(r.page, { backgroundImage: DOWN });
	const b = el(r.page, { backgroundImage: DOWN, position: "static" });
	r.paint.classify(a);
	r.paint.classify(b);
	a.live = false;
	b.live = false;
	r.paint.ramp();
	for (const x of [a, b])
	{
		assert.deepEqual([...x.props.keys()], []);
		assert.deepEqual(Object.keys(x.dataset), []);
	}
	r.page.deliver();
	assert.equal(r.f.jobs.size, 0, "letting go is not news");
	// no longer ours: a rewrite of its style is not followed
	r.rewrite(a, "rgb(200, 0, 0)");
	assert.equal(r.f.jobs.size, 0);
	a.live = true;
	r.paint.classify(a);
	assert.equal(a.dataset.tuiD2, "rise");
});
