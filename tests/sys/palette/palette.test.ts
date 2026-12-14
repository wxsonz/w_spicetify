// tests for sys/palette, one per contract behaviour (B1..B7), with a fake
// fetch, a fake style target and a breaker on a fake world (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	palette_make, PALETTE_POLL_MS, PALETTE_HURRY_MS, PALETTE_HURRY_POLLS,
} from "../../../sys/palette/index.ts";
import type { t_palette_world } from "../../../sys/palette/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import type { t_breaker_world, t_handle } from "../../../sys/breaker/index.ts";

const URL_ = "http://hud.test/theme";
const NAMES = ["red", "green", "yellow", "blue", "magenta", "cyan"];

// a theme whose ansi colours are `<tag>0`..`<tag>15`
function theme(tag: string): string
{
	const ansi = Array.from({ length: 16 }, (_, i) => `${tag}${i}`);
	return JSON.stringify({ ghostty: { schemes: {
		dark: { ansi: ansi.map((c) => `d${c}`) },
		light: { ansi: ansi.map((c) => `l${c}`) } } } });
}

type t_rig =
{
	world: t_palette_world;
	props: Map<string, string>;
	log: string[];
	answer: { text: string | null };
	dark: { on: boolean };
	intervals: Map<t_handle, { fn: () => void; ms: number }>;
	base: { changed: (() => void) | null };
	clock: { ms: number };
	make: () => ReturnType<typeof palette_make>;
};

function rig(): t_rig
{
	const props = new Map<string, string>();
	const log: string[] = [];
	const answer: { text: string | null } = { text: theme("a") };
	const dark = { on: true };
	const intervals = new Map<t_handle, { fn: () => void; ms: number }>();
	const base: { changed: (() => void) | null } = { changed: null };
	const clock = { ms: 0 };
	let next = 1;
	const world: t_palette_world =
	{
		fetch_text: async (url) =>
		{
			log.push(`fetch ${url}`);
			if (answer.text === null)
				throw new Error("server down");
			return answer.text;
		},
		is_dark: () =>
		{
			log.push("is_dark");
			return dark.on;
		},
		style: {
			setProperty: (k, v) =>
			{
				log.push(`set ${k}`);
				props.set(k, v);
			},
			removeProperty: (k) =>
			{
				log.push(`remove ${k}`);
				return props.delete(k);
			},
		},
		watch_base: (fn) =>
		{
			base.changed = fn;
			return () =>
			{
				base.changed = null;
			};
		},
	};
	const bw: t_breaker_world =
	{
		now_ms: () => clock.ms,
		set_timeout: () => next++,
		clear_timeout: () => undefined,
		set_interval: (fn, ms) =>
		{
			intervals.set(next, { fn, ms });
			return next++;
		},
		clear_interval: (h) => void intervals.delete(h),
		request_frame: () => next++,
		cancel_frame: () => undefined,
		report: () => undefined,
	};
	const brk = breaker_make(bw, () => undefined);
	const make = () => palette_make(brk, world, URL_,
		() => void log.push("on_base"));
	return { world, props, log, answer, dark, intervals, base, clock, make };
}

const settle = (): Promise<void> => new Promise((r) => setImmediate(r));

test("B1 a theme sets the six accents, dark or light", async () =>
{
	const r = rig();
	const p = r.make();
	await p.poll();
	assert.deepEqual([...r.props.keys()], NAMES.map((n) => `--tui-${n}`));
	assert.equal(r.props.get("--tui-red"), "da9", "dark, bright half");
	r.dark.on = false;
	r.answer.text = theme("b");
	await p.poll();
	assert.equal(r.props.get("--tui-cyan"), "lb14");
});

test("B2 the same text again reads and writes nothing", async () =>
{
	const r = rig();
	const p = r.make();
	await p.poll();
	r.log.length = 0;
	await p.poll();
	assert.deepEqual(r.log, [`fetch ${URL_}`]);
	r.answer.text = theme("c");
	await p.poll();
	assert.equal(r.props.get("--tui-red"), "dc9");
});

test("B3 a failed fetch or a text with no palette writes nothing", async () =>
{
	const r = rig();
	const p = r.make();
	r.answer.text = null;
	await p.poll();
	r.answer.text = "{not json";
	await p.poll();
	assert.equal(r.props.size, 0);
	r.log.length = 0;
	await p.poll();
	assert.deepEqual(r.log, [`fetch ${URL_}`], "bad text remembered");
});

test("B4 start polls now, then every 3000 ms through the breaker", async () =>
{
	const r = rig();
	const p = r.make();
	p.start();
	await settle();
	assert.equal(r.props.get("--tui-red"), "da9");
	assert.equal(r.intervals.size, 1);
	const [tick] = [...r.intervals.values()];
	assert.equal(tick.ms, PALETTE_POLL_MS);
	r.answer.text = theme("t");
	tick.fn();
	await settle();
	assert.equal(r.props.get("--tui-red"), "dt9");
});

test("B5 dispose stops the tick and removes the six properties", async () =>
{
	const r = rig();
	const p = r.make();
	p.start();
	await settle();
	p.dispose();
	assert.equal(r.intervals.size, 0);
	assert.equal(r.props.size, 0);
	assert.equal(r.base.changed, null, "no longer watching");
	const fresh = rig();
	fresh.make().dispose();
	assert.deepEqual(fresh.log, NAMES.map((n) => `remove --tui-${n}`),
		"removed even when never set");
});

test("B6 a poll that lands after dispose writes nothing", async () =>
{
	const r = rig();
	const p = r.make();
	let land: (text: string) => void = () => undefined;
	r.world.fetch_text = () => new Promise((ok) =>
	{
		land = ok;
	});
	const late = p.poll();
	p.dispose();
	r.log.length = 0;
	land(theme("late"));
	await late;
	assert.deepEqual(r.log, [], "no read of the scheme, no write");
	assert.equal(r.props.size, 0);
});

test("B7 a recolour: repaint, and ask for the theme often", async () =>
{
	const r = rig();
	const p = r.make();
	p.start();
	await settle();
	const fast = (): { fn: () => void; ms: number } | undefined =>
		[...r.intervals.values()].find((i) => i.ms === PALETTE_HURRY_MS);

	// the colours change: the wiring is told, the theme asked for at once
	r.log.length = 0;
	r.base.changed?.();
	await settle();
	assert.deepEqual(r.log, ["on_base", `fetch ${URL_}`]);
	assert.ok(fast(), "the fast poll runs");
	// the scheme lands later: applied by the fast poll, which then stops
	r.answer.text = theme("n");
	fast()?.fn();
	await settle();
	assert.equal(r.props.get("--tui-red"), "dn9");
	assert.equal(fast(), undefined, "calm again");
	assert.equal(r.intervals.size, 1, "the slow tick is still there");

	// a scheme that never changes: the fast poll gives up after its count
	r.base.changed?.();
	await settle();
	const tick = fast();
	for (let i = 1; i < PALETTE_HURRY_POLLS; i++)
	{
		r.clock.ms += PALETTE_HURRY_MS;
		tick?.fn();
	}
	assert.ok(fast(), "one poll left");
	r.clock.ms += PALETTE_HURRY_MS;
	tick?.fn();
	assert.equal(fast(), undefined, "given up");

	// dispose stops a fast poll that is running
	r.base.changed?.();
	p.dispose();
	assert.equal(r.intervals.size, 0);
});
