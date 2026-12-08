// tests for sys/dissolve, one per contract behaviour (B1..B5), on fake
// elements and a fake breaker world (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { dissolve_make } from "../../../sys/dissolve/index.ts";
import type { t_dissolve_el } from "../../../sys/dissolve/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

type t_el = t_dissolve_el & { cls: Set<string>; log: string[] };

function el(): t_el
{
	const cls = new Set<string>();
	const log: string[] = [];
	return {
		cls, log,
		classList: {
			add: (...n) => n.forEach((c) =>
			{
				log.push(`+${c}`);
				cls.add(c);
			}),
			remove: (...n) => n.forEach((c) =>
			{
				log.push(`-${c}`);
				cls.delete(c);
			}),
		},
	};
}

function rig(reduced = false)
{
	const f = fake_breaker_world();
	const brk = breaker_make(f.world, () => undefined);
	const restarted: t_dissolve_el[] = [];
	const d = dissolve_make(brk, {
		reduced_motion: () => reduced,
		restart: (e) =>
		{
			(e as t_el).log.push("restart");
			restarted.push(e);
		},
	}, 180);
	return { f, d, restarted };
}

test("B1 a second dissolve ends the first, whose after never runs", () =>
{
	const { f, d } = rig();
	const e = el();
	let after1 = 0;
	let after2 = 0;
	d.play(e, "out", { extra: ["tui-leaving"], after: () => after1++ });
	const [first] = [...f.jobs.keys()];
	d.play(e, "in", { after: () => after2++ });
	assert.ok(f.cleared.includes(first), "first timer cancelled");
	assert.deepEqual([...e.cls], ["tui-in"]);
	f.fire_all();
	assert.equal(after1, 0);
	assert.equal(after2, 1);
	assert.equal(e.cls.size, 0);
});

test("B2 classes stay for duration + 20 ms, then off, then after", () =>
{
	const { f, d } = rig();
	const e = el();
	const order: string[] = [];
	d.play(e, "in", { after: () => order.push(`after ${[...e.cls]}`) });
	const [job] = [...f.jobs.values()];
	assert.equal(job.ms, 200);
	assert.equal(job.kind, "timeout");
	assert.deepEqual([...e.cls], ["tui-in"]);
	f.fire_all();
	assert.deepEqual(order, ["after "], "classes already off");
});

test("B3 reduced motion: no classes, after at once", () =>
{
	const { f, d, restarted } = rig(true);
	const e = el();
	let after = 0;
	d.play(e, "out", { after: () => after++ });
	assert.equal(after, 1);
	assert.equal(e.log.length, 0);
	assert.equal(restarted.length, 0);
	assert.equal(f.jobs.size, 0);
});

test("B4 dispose ends every dissolve playing, without after", () =>
{
	const { f, d } = rig();
	const a = el();
	const b = el();
	let after = 0;
	d.play(a, "in", { after: () => after++ });
	d.play(b, "out", { extra: ["x"], after: () => after++ });
	const timers = [...f.jobs.keys()];
	d.dispose();
	assert.equal(a.cls.size + b.cls.size, 0);
	assert.deepEqual(f.cleared.sort(), timers.sort());
	f.fire_all();
	assert.equal(after, 0);
});

test("B5 restart before the classes; extra on and off; null ignored", () =>
{
	const { f, d } = rig();
	const e = el();
	d.play(e, "out", { extra: ["tui-leaving"] });
	assert.deepEqual(e.log, ["restart", "+tui-out", "+tui-leaving"]);
	f.fire_all();
	assert.deepEqual(e.log.slice(3), ["-tui-out", "-tui-leaving"]);
	d.play(null, "in");
	d.play(undefined, "in");
	assert.equal(f.jobs.size, 0);
});
