// tests for sys/meters, one per contract behaviour (B1..B11), on a fake
// player, meters, pane and bar (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { meters_make } from "../../../sys/meters/index.ts";
import type {
	t_meters_world, t_meters_meter, t_meters_host, t_meters_event,
} from "../../../sys/meters/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

type t_fake_meter = t_meters_meter &
{
	fill: string; top: string; bottom: string; connected: boolean;
};

function fake_meter(): t_fake_meter
{
	const m: t_fake_meter =
	{
		fill: "", top: "", bottom: "", connected: false,
		track: new EventTarget(),
		down_at: (y) => y / 100,
		capture: () => undefined,
		is_connected: () => m.connected,
		set_fill: (f) => { m.fill = f; },
		set_top: (t) => { m.top = t; },
		set_bottom: (t) => { m.bottom = t; },
		remove: () => { m.connected = false; },
	};
	return m;
}

function rig()
{
	const f = fake_breaker_world();
	const brk = breaker_make(f.world, () => undefined);
	const prog = fake_meter();
	const vol = fake_meter();
	const state = { duration: 200000, progress: 50000, volume: 0.5,
		cover: "spotify:image:ab12", broken: false, column: true,
		label: "Pause" };
	const calls: string[] = [];
	const tags = { play: null as string | null, vol: null as string | null,
		cover: "" };
	const appended = { n: 0 };
	const listeners = new Map<t_meters_event, Set<() => void>>();
	const ready = (): void =>
	{
		if (state.broken)
			throw new Error("not ready");
	};
	const host: t_meters_host =
	{
		is_column: () => state.column,
		append: (a, b) =>
		{
			appended.n++;
			(a as t_fake_meter).connected = true;
			(b as t_fake_meter).connected = true;
		},
		set_cover: (v) => { tags.cover = v; },
	};
	const now_host = { value: host };
	const world: t_meters_world =
	{
		prog, vol,
		host: () => now_host.value,
		bar: () => ({
			play_label: () => state.label,
			set_play: (v) => { tags.play = v; },
			set_volume: (v) => { tags.vol = v; },
		}),
		player: {
			duration_ms: () => { ready(); return state.duration; },
			progress_ms: () => state.progress,
			volume: () => { ready(); return state.volume; },
			set_volume: (v) =>
			{
				calls.push(`volume ${v.toFixed(2)}`);
				state.volume = v;
			},
			seek: (ms) => void calls.push(`seek ${ms}`),
			cover_uri: () => { ready(); return state.cover; },
			listen: (e, fn) =>
			{
				listeners.set(e, (listeners.get(e) ?? new Set()).add(fn));
			},
			unlisten: (e, fn) => void listeners.get(e)?.delete(fn),
		},
	};
	const meters = meters_make(brk, world);
	const emit = (e: t_meters_event): void =>
		listeners.get(e)?.forEach((fn) => fn());
	const count = (): number =>
		[...listeners.values()].reduce((n, s) => n + s.size, 0);
	return { f, brk, meters, prog, vol, state, calls, tags, appended,
		now_host, host, emit, count };
}

// a pointer or wheel event at a height of the track (0 top .. 100 bottom)
function send(m: t_meters_meter, type: string, y = 0, extra: object = {}): void
{
	const e = new Event(type, { cancelable: true });
	Object.assign(e, { button: 0, pointerId: 1, clientY: y }, extra);
	m.track.dispatchEvent(e);
}

test("B1 a seek happens once, on release", () =>
{
	const r = rig();
	send(r.prog, "pointerdown", 10);
	send(r.prog, "pointermove", 20);
	send(r.prog, "pointermove", 30);
	assert.deepEqual(r.calls, []);
	send(r.prog, "pointerup", 25);
	assert.deepEqual(r.calls, ["seek 50000"]);
	send(r.prog, "pointermove", 40);
	send(r.prog, "pointerup", 40);
	send(r.prog, "pointerdown", 40);
	send(r.prog, "pointercancel", 40);
	send(r.prog, "pointerdown", 40, { button: 2 });
	send(r.prog, "pointerup", 40);
	assert.deepEqual(r.calls, ["seek 50000"]);
});

test("B2 while dragging the time shows where it would land", () =>
{
	const r = rig();
	r.meters.place();
	assert.equal(r.prog.top, "[0:50]");
	assert.equal(r.prog.bottom, "[3:20]");
	send(r.prog, "pointerdown", 75);
	assert.equal(r.prog.top, "[2:30]");
	assert.equal(r.prog.fill, "0.7500");
	r.emit("onprogress");
	assert.equal(r.prog.top, "[2:30]");
	send(r.prog, "pointercancel");
	assert.equal(r.prog.top, "[0:50]");
	assert.equal(r.prog.fill, "0.2500");
	send(r.prog, "pointerdown", 75);
	send(r.prog, "pointerup", 75);
	assert.equal(r.prog.top, "[0:50]");
});

test("B3 the volume follows the pointer, upwards", () =>
{
	const r = rig();
	send(r.vol, "pointerdown", 25);
	send(r.vol, "pointermove", -40);
	send(r.vol, "pointerup", 140);
	assert.deepEqual(r.calls,
		["volume 0.75", "volume 1.00", "volume 0.00"]);
});

test("B4 the wheel steps the volume within 0 and 1", () =>
{
	const r = rig();
	r.state.volume = 0.98;
	send(r.vol, "wheel", 0, { deltaY: -3 });
	send(r.vol, "wheel", 0, { deltaY: 120 });
	r.state.volume = 0.02;
	send(r.vol, "wheel", 0, { deltaY: 1 });
	send(r.prog, "wheel", 0, { deltaY: 1 });
	assert.deepEqual(r.calls,
		["volume 1.00", "volume 0.95", "volume 0.00"]);
});

test("B5 the ends: volume 0 and 1, no duration", () =>
{
	const r = rig();
	r.state.volume = 0;
	r.state.duration = 0;
	r.meters.place();
	assert.deepEqual([r.vol.fill, r.vol.top, r.vol.bottom],
		["0.0000", "vol", "0"]);
	assert.equal(r.prog.fill, "0.0000");
	r.state.volume = 1;
	r.meters.place();
	assert.deepEqual([r.vol.fill, r.vol.bottom], ["1.0000", "100"]);
});

test("B6 written only in a column; appended when it must be", () =>
{
	const r = rig();
	r.state.column = false;
	r.meters.place();
	r.meters.place();
	assert.equal(r.appended.n, 1);
	assert.equal(r.vol.fill, "");
	r.prog.connected = false;
	r.meters.place();
	assert.equal(r.appended.n, 2);
	r.now_host.value = { ...r.host };
	r.meters.place();
	assert.equal(r.appended.n, 3);
});

test("B7 the cover is the 640 px picture, or none", () =>
{
	const r = rig();
	r.meters.place();
	assert.equal(r.tags.cover, "url(\"https://i.scdn.co/image/ab12\")");
	r.state.cover = "https://elsewhere/x.png";
	r.meters.place();
	assert.equal(r.tags.cover, "");
});

test("B8 the bar's play and volume tags", () =>
{
	const r = rig();
	r.meters.sync_bar();
	assert.deepEqual([r.tags.play, r.tags.vol], ["1", "50"]);
	r.state.label = "Play";
	r.state.volume = 0;
	r.emit("onplaypause");
	assert.equal(r.tags.play, "1");
	assert.deepEqual([...r.f.jobs.values()].map((j) => j.ms), [50]);
	r.f.fire_all();
	assert.deepEqual([r.tags.play, r.tags.vol], ["0", "0"]);
	r.state.label = "";
	r.tags.play = null;
	r.meters.sync_bar();
	assert.equal(r.tags.play, null);
});

test("B9 player events update; a broken player changes nothing", () =>
{
	const r = rig();
	r.meters.place();
	r.state.progress = 100000;
	r.state.cover = "spotify:image:cd34";
	r.emit("onprogress");
	assert.equal(r.prog.top, "[1:40]");
	assert.match(r.tags.cover, /ab12/);
	r.emit("songchange");
	assert.match(r.tags.cover, /cd34/);
	r.state.broken = true;
	r.state.progress = 0;
	r.emit("onvolume");
	r.meters.sync_bar();
	assert.equal(r.prog.top, "[1:40]");
	assert.equal(r.tags.vol, null);
});

test("B10 dispose leaves no meter, cover, tag or listener", () =>
{
	const r = rig();
	r.meters.place();
	r.meters.sync_bar();
	r.brk.dispose();
	r.meters.dispose();
	assert.equal(r.prog.connected, false);
	assert.equal(r.vol.connected, false);
	assert.deepEqual(r.tags, { play: null, vol: null, cover: "" });
	assert.equal(r.count(), 0);
});

test("B11 a dispose mid-drag drops the drag's listeners", () =>
{
	const r = rig();
	send(r.prog, "pointerdown", 10);
	send(r.vol, "pointerdown", 25, { pointerId: 2 });
	r.brk.dispose();
	r.meters.dispose();
	send(r.prog, "pointermove", 20);
	send(r.vol, "pointermove", 50);
	send(r.prog, "pointerup", 30);
	send(r.vol, "pointerup", 75);
	assert.deepEqual(r.calls, ["volume 0.75"]);
});
