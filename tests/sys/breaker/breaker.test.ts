// tests for sys/breaker, one per contract behaviour (B1..B6), on a fake
// world: the test moves the clock and fires the timers (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { breaker_make } from "../../../sys/breaker/index.ts";
import type { t_breaker_world, t_handle } from "../../../sys/breaker/index.ts";

type t_fake =
{
	world: t_breaker_world;
	now: { ms: number };
	pending: Map<t_handle, () => void>;
	cleared: t_handle[];
	reports: string[];
	fire_all: () => void;
};

// a world whose timers, intervals and frames wait in `pending` until
// fire_all() runs them once each
function fake(): t_fake
{
	const now = { ms: 0 };
	const pending = new Map<t_handle, () => void>();
	const cleared: t_handle[] = [];
	const reports: string[] = [];
	let next = 1;
	const add = (fn: () => void): t_handle =>
	{
		pending.set(next, fn);
		return next++;
	};
	const drop = (h: t_handle): void =>
	{
		cleared.push(h);
		pending.delete(h);
	};
	const world: t_breaker_world =
	{
		now_ms: () => now.ms,
		set_timeout: add,
		clear_timeout: drop,
		set_interval: add,
		clear_interval: drop,
		request_frame: add,
		cancel_frame: drop,
		report: (m, e) => reports.push(e === undefined ? m : `${m} | ${e}`),
	};
	const fire_all = (): void =>
	{
		for (const [h, fn] of [...pending])
		{
			pending.delete(h);
			fn();
		}
	};
	return { world, now, pending, cleared, reports, fire_all };
}

test("B1 a runaway trips once, and then everything is a no-op", () =>
{
	const f = fake();
	let trips = 0;
	const b = breaker_make(f.world, () => trips++);
	let runs = 0;
	const g = b.guard("x", () => ++runs, 3);
	assert.deepEqual([g(), g(), g()], [1, 2, 3]);
	assert.equal(g(), undefined, "the 4th call in one second trips");
	assert.equal(runs, 3);
	assert.equal(trips, 1);
	assert.ok(b.is_dead());
	assert.deepEqual(f.reports, ["runaway x: disabling"]);
	assert.equal(g(), undefined);
	assert.equal(b.guard("y", () => 1)(), undefined, "a new guard too");
	let fired = 0;
	b.later("t", () => fired++, 10);
	b.next_frame("f", () => fired++);
	b.every("e", () => fired++, 10);
	f.fire_all();
	assert.equal(fired, 0);
	assert.equal(trips, 1, "no second trip");
	assert.ok(b.runaway("x"));
});

test("B1 calls spread over more than a second never trip", () =>
{
	const f = fake();
	let trips = 0;
	const b = breaker_make(f.world, () => trips++);
	const g = b.guard("x", () => 1, 2);
	for (let i = 0; i < 10; i++)
	{
		f.now.ms += 600;
		assert.equal(g(), 1);
		f.now.ms += 600;
		assert.equal(g(), 1);
	}
	assert.equal(trips, 0);
	assert.ok(!b.is_dead());
});

test("B2 a throwing on_trip still leaves it dead", () =>
{
	const f = fake();
	const b = breaker_make(f.world, () =>
	{
		throw new Error("boom");
	});
	assert.equal(b.runaway("x", 0), true);
	assert.ok(b.is_dead());
	assert.deepEqual(f.reports,
		["runaway x: disabling", "dispose failed | Error: boom"]);
});

test("B3 dispose clears timeouts, intervals and frames, once", () =>
{
	const f = fake();
	const b = breaker_make(f.world, () => undefined);
	let fired = 0;
	const t = b.later("t", () => fired++, 10);
	const r = b.next_frame("f", () => fired++);
	const e = b.every("e", () => fired++, 10);
	b.dispose();
	assert.deepEqual(f.cleared.sort(), [t, r, e].sort());
	assert.equal(f.pending.size, 0);
	f.fire_all();
	assert.equal(fired, 0);
	assert.ok(b.is_dead() && b.is_disposed());
	b.dispose();
	assert.equal(f.cleared.length, 3, "a second dispose does nothing");
});

test("B4 dispose removes the listeners on added", () =>
{
	const f = fake();
	const b = breaker_make(f.world, () => undefined);
	const target = new EventTarget();
	let heard = 0;
	b.on(target, "ping", () => heard++);
	b.on(target, "ping", () => heard++, { capture: true });
	target.dispatchEvent(new Event("ping"));
	assert.equal(heard, 2);
	b.dispose();
	target.dispatchEvent(new Event("ping"));
	assert.equal(heard, 2);
});

test("B5 cancel clears a timeout or interval; fired ones are gone", () =>
{
	const f = fake();
	const b = breaker_make(f.world, () => undefined);
	let fired = 0;
	const t = b.later("t", () => fired++, 10);
	const e = b.every("e", () => fired++, 10);
	b.cancel(t);
	b.cancel(e);
	assert.deepEqual(f.cleared, [t, e]);
	assert.equal(f.pending.size, 0);
	b.later("u", () => fired++, 10);
	b.next_frame("f", () => fired++);
	f.fire_all();
	assert.equal(fired, 2);
	b.dispose();
	assert.deepEqual(f.cleared, [t, e], "nothing left to clear");
});

test("B6 guard keeps this and the arguments, and returns the value", () =>
{
	const b = breaker_make(fake().world, () => undefined);
	const self = { k: 2 };
	const g = b.guard("x", function (this: unknown, a: number, c: number)
	{
		return (this as { k: number }).k * a + c;
	});
	assert.equal(g.call(self, 3, 1), 7);
});
