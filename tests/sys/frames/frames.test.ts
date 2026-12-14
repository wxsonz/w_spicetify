// tests for sys/frames, one per contract behaviour (B1..B10), on fake panes,
// page and top bar (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { frames_make } from "../../../sys/frames/index.ts";
import type {
	t_frames_world, t_frames_host, t_frames_pane, t_frames_tinted,
	t_frames_bar, t_frames_title,
} from "../../../sys/frames/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { dissolve_make } from "../../../sys/dissolve/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

function fake_host()
{
	const h = { n: null as number | null, boxes: 0, live: 0,
		connected: true, writes: [] as string[] };
	const host: t_frames_host =
	{
		add_frame: (n) =>
		{
			h.n = n;
			h.boxes++;
			h.live++;
			h.connected = true;
			return {
				is_connected: () => h.connected,
				set_title: (t) => void h.writes.push(`t ${t}`),
				set_foot: (t) => void h.writes.push(`f ${t}`),
				remove: () => { h.live--; },
			};
		},
		untag: (n) =>
		{
			if (n === undefined || h.n === n)
				h.n = null;
		},
	};
	return { h, host };
}

function classes()
{
	const set = new Set<string>();
	return { set, classList: {
		add: (...n: string[]) => n.forEach((c) => set.add(c)),
		remove: (...n: string[]) => n.forEach((c) => set.delete(c)),
	} };
}

function fake_bar()
{
	const el = classes();
	const state = { colour: "", opacity: 0, solid: false,
		base: "#102030" };
	const bar: t_frames_bar =
	{
		el,
		base_colour: () => state.base,
		opacity: () => state.opacity,
		is_solid: () => state.solid,
		set_solid: (on) => { state.solid = on; },
		set_colour: (v) => { state.colour = v; },
		stop_leaving: () => el.set.delete("tui-leaving"),
		clear: () =>
		{
			state.colour = "";
			state.solid = false;
			el.set.clear();
		},
	};
	return { el, state, bar };
}

function tinted(colour: string)
{
	const t = { colour, in_page: true };
	const el: t_frames_tinted =
		{ fill: () => t.colour, is_in_page: () => t.in_page };
	return { t, el };
}

function rig()
{
	const f = fake_breaker_world();
	const brk = breaker_make(f.world, () => undefined);
	const dissolver = dissolve_make(brk,
		{ reduced_motion: () => false, restart: () => undefined }, 180);
	const lib = fake_host();
	const npv = fake_host();
	const at = { lib: lib.host as t_frames_host | null,
		npv: null as t_frames_host | null };
	const text = { foot: "1", throws: false };
	const panes: t_frames_pane[] =
	[
		{ n: 1, host: () => at.lib, title: () => "lib", foot: () =>
		{
			if (text.throws)
				throw new Error("not loaded");
			return text.foot;
		} },
		{ n: 3, optional: true, host: () => at.npv, title: () => "npv",
			foot: () => "x" },
	];
	const bar = fake_bar();
	const title = { el: classes(), shown: false };
	const title_value: t_frames_title =
		{ el: title.el, is_shown: () => title.shown };
	const page = { header: null as t_frames_tinted | null,
		list: [] as t_frames_tinted[], vars: new Map<string, string>(),
		photo: false, bar: bar.bar as t_frames_bar | null,
		title: title_value as t_frames_title | null };
	const seen = { scans: 0, bars: 0, checks: 0, framed: 0, follows: 0,
		watching: true };
	const scroll = new EventTarget();
	const world: t_frames_world =
	{
		panes,
		check_layout: () => { seen.checks++; },
		framed: () => { seen.framed++; },
		count: (k) =>
		{
			if (k === "bar")
				seen.bars++;
			else
				seen.scans++;
		},
		now_ms: () => f.now.ms,
		main: () => ({
			header: () => page.header,
			candidates: () => page.list,
			background: () => "rgb(100, 100, 100)",
			mark_photo: () => { page.photo = true; },
			set_var: (k, v) =>
			{
				if (v === null)
					page.vars.delete(k);
				else
					page.vars.set(k, v);
			},
			clear: () =>
			{
				page.vars.clear();
				page.photo = false;
			},
		}),
		bar: () => page.bar,
		title: () => page.title,
		watch_bar: () => ({
			follow: () => { seen.follows++; },
			stop: () => { seen.watching = false; },
		}),
		scroll_target: scroll,
	};
	const frames = frames_make(brk, world, dissolver);
	// the tint as the page shows it: under the bar's 0.6 black shade
	const tint = (): string | undefined =>
	{
		frames.top_bar();
		return page.vars.get("--tui-page-dark");
	};
	return { f, brk, frames, lib, npv, at, text, page, bar, title, seen,
		scroll, tint };
}

test("B1 a frame's texts are written only when they changed", () =>
{
	const r = rig();
	r.frames.frame_all();
	r.frames.frame_all();
	assert.deepEqual(r.lib.h.writes, ["t [1] lib", "f 1"]);
	r.text.foot = "2";
	r.frames.frame_all();
	assert.deepEqual(r.lib.h.writes.slice(2), ["f 2"]);
	assert.equal(r.seen.checks, 3);
	assert.equal(r.seen.framed, 3);
});

test("B2 many scrolls make one footer update a frame", () =>
{
	const r = rig();
	for (let i = 0; i < 20; i++)
		r.scroll.dispatchEvent(new Event("scroll"));
	r.frames.foot_soon();
	assert.equal(r.f.jobs.size, 1);
	r.f.fire_all();
	assert.equal(r.seen.checks, 1);
	assert.equal(r.seen.bars, 1);
	r.scroll.dispatchEvent(new Event("scroll"));
	assert.ok([...r.f.jobs.values()].some((j) => j.kind === "frame"));
});

test("B3 frames are made, remade and dropped with their panes", () =>
{
	const r = rig();
	r.at.npv = r.npv.host;
	r.frames.frame_all();
	r.lib.h.connected = false;
	r.frames.frame_all();
	assert.deepEqual([r.lib.h.boxes, r.lib.h.live], [2, 1]);
	r.at.npv = null;
	r.at.lib = null;
	r.frames.frame_all();
	assert.deepEqual([r.npv.h.live, r.npv.h.n], [0, null]);
	assert.deepEqual([r.lib.h.live, r.lib.h.n], [1, 1]);
	const other = fake_host();
	r.at.lib = other.host;
	r.frames.frame_all();
	assert.deepEqual([r.lib.h.live, other.h.live], [0, 1]);
});

test("B4 a text that throws is empty, the rest are filled", () =>
{
	const r = rig();
	r.at.npv = r.npv.host;
	r.text.throws = true;
	r.frames.frame_all();
	assert.deepEqual(r.lib.h.writes, ["t [1] lib"]);
	assert.deepEqual(r.npv.h.writes, ["t [3] npv", "f x"]);
});

test("B5 where the tint comes from", () =>
{
	const r = rig();
	assert.equal(r.tint(), "rgba(6,13,19,1)");
	r.f.now.ms = 5000;
	const faint = tinted("rgba(9, 9, 9, 0.5)");
	const band = tinted("rgb(10, 20, 30)");
	r.page.list = [faint.el, band.el];
	assert.equal(r.tint(), "rgba(4,8,12,1)");
	band.t.colour = "rgb(40, 50, 60)";
	r.page.list = [];
	assert.equal(r.tint(), "rgba(16,20,24,1)");
	r.page.header = tinted("rgb(70, 80, 90)").el;
	assert.equal(r.tint(), "rgba(28,32,36,1)");
	r.page.header = null;
	r.bar.state.base = "nothing";
	r.page.bar = r.bar.bar;
	band.t.in_page = false;
	assert.notEqual(r.tint(), "rgba(16,20,24,1)");
});

test("B6 a fruitless search waits 2 s, or for a navigation", () =>
{
	const r = rig();
	r.f.now.ms = 100;
	r.frames.top_bar();
	r.f.now.ms = 2100;
	r.frames.top_bar();
	assert.equal(r.seen.scans, 1);
	r.frames.navigated();
	r.frames.top_bar();
	assert.equal(r.seen.scans, 2);
	r.f.now.ms = 4200;
	r.frames.top_bar();
	assert.equal(r.seen.scans, 3);
});

test("B7 the band follows the page colour and Spotify's title", () =>
{
	const r = rig();
	r.page.header = tinted("rgb(100, 200, 50)").el;
	r.frames.top_bar();
	assert.equal(r.bar.state.colour, "rgba(40,80,20,1)");
	assert.equal(r.page.vars.get("--tui-page-dark"), "rgba(40,80,20,1)");
	assert.equal(r.page.photo, true);
	assert.equal(r.bar.state.solid, false);
	r.title.shown = true;
	r.frames.top_bar();
	assert.equal(r.bar.state.solid, true);
	r.page.title = null;
	r.bar.state.opacity = 0.4;
	r.frames.top_bar();
	assert.equal(r.bar.state.solid, false);
	r.bar.state.opacity = 0.5;
	r.frames.top_bar();
	assert.equal(r.bar.state.solid, true);
});

test("B8 a new bar just is; a change on it dissolves", () =>
{
	const r = rig();
	r.title.shown = true;
	r.frames.top_bar();
	assert.equal(r.bar.el.set.size, 0);
	r.title.shown = false;
	r.frames.top_bar();
	assert.deepEqual([...r.bar.el.set], ["tui-out", "tui-leaving"]);
	assert.deepEqual([...r.title.el.set], ["tui-out"]);
	r.title.shown = true;
	r.frames.top_bar();
	assert.deepEqual([...r.bar.el.set], ["tui-in"]);
	const next = fake_bar();
	r.page.bar = next.bar;
	r.title.shown = false;
	r.frames.top_bar();
	assert.equal(next.el.set.size, 0);
	assert.equal(r.seen.follows, 2);
});

test("B9 a bar flipping too fast is left alone", () =>
{
	const r = rig();
	for (let i = 0; i <= 40; i++)
	{
		r.title.shown = i % 2 === 0;
		r.frames.top_bar();
	}
	assert.ok(r.brk.is_dead());
	assert.equal(r.bar.state.solid, false);
});

test("B10 dispose leaves no frame, number, property or class", () =>
{
	const r = rig();
	r.at.npv = r.npv.host;
	r.page.header = tinted("rgb(1, 2, 3)").el;
	r.title.shown = true;
	r.frames.frame_all();
	r.frames.top_bar();
	r.title.el.classList.add("tui-in");
	r.brk.dispose();
	r.frames.dispose();
	assert.deepEqual([r.lib.h.live, r.lib.h.n], [0, null]);
	assert.deepEqual([r.npv.h.live, r.npv.h.n], [0, null]);
	assert.equal(r.page.vars.size, 0);
	assert.equal(r.page.photo, false);
	assert.deepEqual([r.bar.state.colour, r.bar.state.solid], ["", false]);
	assert.equal(r.title.el.set.size, 0);
	assert.equal(r.seen.watching, false);
});
