// tests for sys/hud, one per contract behaviour (B1..B9), on a fake view,
// button and server, and a dissolver on a fake breaker world (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { hud_make, hud_url_checked } from "../../../sys/hud/index.ts";
import type { t_hud_world } from "../../../sys/hud/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { dissolve_make } from "../../../sys/dissolve/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

type t_server = { up: boolean; hold: boolean; release: () => void };

function rig(shown = true)
{
	const f = fake_breaker_world();
	const brk = breaker_make(f.world, () => undefined);
	const dissolver = dissolve_make(brk, {
		reduced_motion: () => false,
		restart: () => undefined,
	}, 180);
	const log: string[] = [];
	const cls = new Set<string>();
	const saved: boolean[] = [];
	const now = { ms: 10000 };
	const server: t_server =
		{ up: true, hold: false, release: () => undefined };
	const button = { active: shown, made: 0, click: () => undefined as void,
		throws: false };
	const keys = new EventTarget();
	let frames = 0;
	const world: t_hud_world =
	{
		now_ms: () => now.ms,
		probe: () =>
		{
			log.push("probe");
			const answer = (): Promise<void> => server.up ? Promise.resolve()
				: Promise.reject(new Error("down"));
			if (!server.hold)
				return answer();
			return new Promise((ok, no) =>
			{
				server.release = () => void answer().then(ok, no);
			});
		},
		load_shown: () => shown,
		save_shown: (on) => void saved.push(on),
		view: {
			el: { classList: {
				add: (...n) => n.forEach((c) => cls.add(c)),
				remove: (...n) => n.forEach((c) => cls.delete(c)),
			} },
			set_class: (name, on) =>
			{
				log.push(`${on ? "+" : "-"}${name}`);
				if (on)
					cls.add(name);
				else
					cls.delete(name);
			},
			open_frame: () =>
			{
				frames++;
				log.push("open");
				return {
					remove: () =>
					{
						frames--;
						log.push("close");
					},
					set_pointer: (on) => void log.push(`pointer ${on}`),
				};
			},
			dock: () => void log.push("dock"),
			stop: () => void log.push("stop"),
		},
		make_button: (on_click, active) =>
		{
			button.made++;
			button.active = active;
			button.click = on_click;
			return {
				set_active: (on) =>
				{
					button.active = on;
				},
				remove: () =>
				{
					log.push("button off");
					if (button.throws)
						throw new Error("gone");
				},
			};
		},
		key_target: keys,
		on_layout: () => void log.push("layout"),
	};
	const hud = hud_make(brk, world, dissolver);
	const frames_open = (): number => frames;
	return { f, hud, log, cls, saved, now, server, button, keys, world,
		frames_open };
}

const settle = (): Promise<void> => new Promise((r) => setImmediate(r));

function key(target: EventTarget, k: string, mods = { ctrl: true, alt: true })
{
	const e = new Event("keydown") as Event & Record<string, unknown>;
	Object.assign(e, { key: k, ctrlKey: mods.ctrl, altKey: mods.alt,
		shiftKey: false });
	target.dispatchEvent(e);
}

test("B1 connect: only once, opens when the server answers", async () =>
{
	const r = rig();
	r.server.hold = true;
	r.hud.start();
	r.hud.start();
	r.hud.tick();
	assert.deepEqual(r.log.filter((l) => l === "probe"), ["probe"],
		"no second probe while one is in flight");
	r.server.release();
	await settle();
	assert.equal(r.frames_open(), 1);
	assert.ok(!r.cls.has("offline"));
	r.hud.start();
	await settle();
	assert.equal(r.log.filter((l) => l === "probe").length, 1,
		"no connect with an iframe");
});

test("B1 connect: server down means offline, no iframe", async () =>
{
	const r = rig();
	r.server.up = false;
	r.hud.start();
	await settle();
	assert.equal(r.frames_open(), 0);
	r.f.fire_all();
	assert.ok(r.cls.has("offline"));
	const hidden = rig(false);
	hidden.hud.start();
	await settle();
	assert.ok(!hidden.log.includes("probe"), "not shown: no connect");
});

test("B1 a layout error while going online is ignored", async () =>
{
	const r = rig();
	r.world.on_layout = () =>
	{
		throw new Error("layout not there yet");
	};
	r.hud.start();
	await settle();
	assert.equal(r.frames_open(), 1);
});

test("B2 tick checks a live server at most every 5000 ms", async () =>
{
	const r = rig();
	r.hud.start();
	await settle();
	r.log.length = 0;
	r.hud.tick();
	await settle();
	r.now.ms += 4000;
	r.hud.tick();
	await settle();
	assert.equal(r.log.filter((l) => l === "probe").length, 1);
	r.now.ms += 1001;
	r.server.up = false;
	r.hud.tick();
	await settle();
	assert.equal(r.frames_open(), 0);
	assert.ok(r.cls.has("offline"));
});

test("B3 hiding waits for the dissolve; showing again cancels it", async () =>
{
	const r = rig();
	r.hud.start();
	await settle();
	r.hud.show(false);
	assert.ok(r.cls.has("tui-out"));
	assert.ok(!r.cls.has("collapsed"), "not yet");
	assert.equal(r.frames_open(), 1);
	r.f.fire_all();
	assert.ok(r.cls.has("collapsed"));
	assert.equal(r.frames_open(), 0);
	assert.equal(r.button.active, false);
	assert.deepEqual(r.saved, [false]);

	r.hud.show(true);
	assert.ok(!r.cls.has("collapsed"));
	assert.ok(r.cls.has("tui-in"));
	r.hud.show(false);
	r.hud.show(true);
	r.f.fire_all();
	assert.ok(!r.cls.has("collapsed"), "shown again before it was over");
	assert.deepEqual(r.saved, [false, true, false, true]);
});

test("B3 showing when already shown doesn't dissolve", () =>
{
	const r = rig();
	r.hud.show(true);
	assert.ok(!r.cls.has("tui-in"));
	assert.ok(r.log.includes("layout"));
});

test("B4 Ctrl+Alt+H and the button toggle; other keys don't", () =>
{
	const r = rig();
	key(r.keys, "H");
	assert.equal(r.hud.is_shown(), false);
	r.button.click();
	assert.equal(r.hud.is_shown(), true);
	key(r.keys, "j");
	key(r.keys, "h", { ctrl: true, alt: false });
	assert.equal(r.hud.is_shown(), true);
	assert.equal(r.button.made, 1);
});

test("B4 with no button the key still works", () =>
{
	const r = rig();
	r.world.make_button = () => null;
	const hud = hud_make(breaker_make(fake_breaker_world().world,
		() => undefined), r.world, dissolve_make(
		breaker_make(fake_breaker_world().world, () => undefined),
		{ reduced_motion: () => true, restart: () => undefined }, 180));
	key(r.keys, "h");
	assert.equal(hud.is_shown(), false);
});

test("B5 is_up and block_pointer", async () =>
{
	const r = rig();
	r.hud.block_pointer(true);
	assert.ok(!r.log.some((l) => l.startsWith("pointer")), "no iframe");
	r.hud.start();
	await settle();
	assert.equal(r.hud.is_up(), true);
	r.hud.block_pointer(true);
	r.hud.block_pointer(false);
	assert.deepEqual(r.log.filter((l) => l.startsWith("pointer")),
		["pointer false", "pointer true"]);
	r.hud.show(false);
	r.f.fire_all();
	assert.equal(r.hud.is_up(), false, "collapsed");
});

test("B6 dispose removes the button, even if that throws, and stops", () =>
{
	const r = rig();
	r.button.throws = true;
	r.hud.dispose();
	assert.deepEqual(r.log.slice(-2), ["button off", "stop"]);
});

test("B7 the HUD URL: http(s) kept, anything else the fallback", () =>
{
	const fb = "http://127.0.0.1:7787/?embed=1";
	assert.equal(hud_url_checked("https://x.test:9/?embed=1", fb),
		"https://x.test:9/?embed=1");
	assert.equal(hud_url_checked("http://10.0.0.2:7787/", fb),
		"http://10.0.0.2:7787/");
	for (const bad of [null, "", "not a url", "javascript:alert(1)",
		"file:///etc/passwd", "/relative"])
		assert.equal(hud_url_checked(bad, fb), fb, String(bad));
});

test("B8 shown, slow server: in the layout from the start", async () =>
{
	const r = rig();
	assert.equal(r.hud.is_up(), true);
	assert.ok(!r.cls.has("offline") && !r.cls.has("collapsed"));
	assert.deepEqual([...r.f.jobs.values()].map((j) => j.ms), [10000]);
	r.server.up = false;
	r.hud.start();
	await settle();
	r.hud.tick();
	await settle();
	assert.equal(r.hud.is_up(), true, "a failed probe in the grace");
	r.server.up = true;
	r.hud.tick();
	await settle();
	assert.equal(r.frames_open(), 1);
	assert.equal(r.f.jobs.size, 0, "the grace is over once online");
	assert.ok(!r.log.includes("layout"), "nothing moved");
});

test("B8 shown, no server: out after the grace", async () =>
{
	const r = rig();
	r.server.up = false;
	r.hud.start();
	await settle();
	r.f.fire_all();
	assert.equal(r.hud.is_up(), false);
	assert.ok(r.cls.has("offline"));
	assert.ok(r.log.includes("layout"));
	r.server.up = true;
	r.hud.tick();
	await settle();
	assert.equal(r.hud.is_up(), true, "a later answer brings it back");
});

test("B8 hidden: never in", async () =>
{
	const r = rig(false);
	assert.equal(r.hud.is_up(), false);
	assert.ok(r.cls.has("offline"));
	assert.equal(r.f.jobs.size, 0);
	r.hud.start();
	r.hud.tick();
	await settle();
	assert.equal(r.hud.is_up(), false);
});

test("B9 a probe that lands after dispose changes nothing", async () =>
{
	for (const up of [true, false])
	{
		// connecting: shown at the start, its server slow
		const r = rig();
		r.server.hold = true;
		r.hud.start();
		r.hud.dispose();
		r.log.length = 0;
		r.server.up = up;
		r.server.release();
		await settle();
		assert.deepEqual(r.log, [], `connect, server up: ${up}`);
		assert.equal(r.frames_open(), 0);
	}
	// checking a server that was there
	const r = rig();
	r.hud.start();
	await settle();
	r.server.hold = true;
	r.now.ms += 6000;
	r.hud.tick();
	r.hud.dispose();
	r.log.length = 0;
	r.server.up = false;
	r.server.release();
	await settle();
	assert.deepEqual(r.log, [], "alive");
});
