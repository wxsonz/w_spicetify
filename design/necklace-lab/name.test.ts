// Tests for name.ts: compares continuous joint groove naming against the old
// binary nameNecklace from ../../../audio-hud/dsp.ts across clean, perturbed,
// half/double-time, negative-noise and hysteresis cases.
import test from "node:test";
import assert from "node:assert/strict";
import { nameNecklace } from "../../../audio-hud/dsp.ts";
import { GROOVES } from "./signals.ts";
import { name_groove } from "./name.ts";

/* Old rotation + binary thresholding from audio-hud/dsp.ts:604-621 */
function old_name_bands(raw: number[][], steps: number): {
	groove: string; rot: number;
}
{
	const norm = raw.map((a) =>
	{
		let lo = Infinity;
		let hi = -Infinity;
		for (const x of a)
		{
			if (x < lo)
				lo = x;
			if (x > hi)
				hi = x;
		}
		return a.map((x) => (hi > lo ? (x - lo) / (hi - lo) : 0));
	});
	const low = norm[0];
	const mx = Math.max(...low);
	const cand: number[] = [];
	let rot = 0;
	let bv = Infinity;

	for (let k = 0; k < steps; k++)
	{
		if (low[k] >= 0.9 * mx)
			cand.push(k);
	}
	for (const k of cand)
	{
		const v = norm[1][k] + norm[2][k];
		if (v < bv)
		{
			bv = v;
			rot = k;
		}
	}
	const rotated = norm.map((a) => a.map((_, k) => a[(k + rot) % steps]));
	const active = rotated.map((a) =>
	{
		const mu = a.reduce((x, y) => x + y, 0) / steps;
		return a
			.map((x, k) => (x >= 0.55 && x > mu + 0.15 ? k : -1))
			.filter((k) => k >= 0);
	});
	return { groove: nameNecklace(active, steps).groove, rot };
}

function make_rng(seed: number): () => number
{
	let a = seed >>> 0;

	return () =>
	{
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function rot_arr(a: number[], r: number): number[]
{
	const n = a.length;

	return a.map((_, i) => a[(i - r + n) % n]);
}

function hit_vec(hits: number[], steps = 16, amps?: number[]): number[]
{
	const a = new Array<number>(steps).fill(0);

	hits.forEach((h, i) => { a[h] = amps ? amps[i] : 1; });
	return a;
}

function add_noise(
	a: number[], floor: number, amp: number, r: () => number): number[]
{
	return a.map((x) => Math.max(0, x + floor + r() * amp));
}

type t_case = { tag: string; expected: string; bands: number[][] };

function build_suite(): t_case[]
{
	const cases: t_case[] = [];
	const r = make_rng(2026);

	/* 1. five canonical grooves under six real-world degradations */
	for (const g of GROOVES)
	{
		for (let trial = 0; trial < 5; trial++)
		{
			const rot = Math.floor(r() * 16);
			const lo0 = hit_vec(g.kick);
			const mid0 = hit_vec(g.snare);
			const hi0 = hit_vec(g.hat);

			cases.push({
				tag: "clean",
				expected: g.name,
				bands: [rot_arr(lo0, rot), rot_arr(mid0, rot),
					rot_arr(hi0, rot)],
			});
			const lo_u = hit_vec(
				g.kick, 16, g.kick.map((_, i) => (i === 0 ? 1 : 0.45)));
			cases.push({
				tag: "uneven-vel",
				expected: g.name,
				bands: [rot_arr(lo_u, rot), rot_arr(mid0, rot),
					rot_arr(hi0, rot)],
			});
			const lo_a = hit_vec(g.kick);
			if (g.kick.length > 1)
				lo_a[g.kick[1]] = 1.6;
			cases.push({
				tag: "accent-off1",
				expected: g.name,
				bands: [rot_arr(lo_a, rot), rot_arr(mid0, rot),
					rot_arr(hi0, rot)],
			});
			const mid_click = mid0.map((x, i) => x + 0.6 * lo0[i]);
			cases.push({
				tag: "click-bleed",
				expected: g.name,
				bands: [rot_arr(lo0, rot), rot_arr(mid_click, rot),
					rot_arr(hi0, rot)],
			});
			const lo_g = add_noise(lo0, 0.25, 0.18, r);
			const mid_g = add_noise(mid0, 0.35, 0.22, r);
			mid_g[(g.snare[0] + 2) % 16] += 0.4;
			mid_g[(g.snare[0] + 5) % 16] += 0.3;
			const hi_g = add_noise(hi0, 0.3, 0.22, r);
			cases.push({
				tag: "ghost+bleed",
				expected: g.name,
				bands: [rot_arr(lo_g, rot), rot_arr(mid_g, rot),
					rot_arr(hi_g, rot)],
			});
			const mid_sw = new Array<number>(16).fill(0);
			for (const h of g.snare)
			{
				mid_sw[h] += 0.65;
				mid_sw[(h + 1) % 16] += 0.35;
			}
			cases.push({
				tag: "swung-spill",
				expected: g.name,
				bands: [
					rot_arr(add_noise(lo0, 0.15, 0.15, r), rot),
					rot_arr(add_noise(mid_sw, 0.2, 0.15, r), rot),
					rot_arr(add_noise(hi0, 0.2, 0.18, r), rot),
				],
			});
		}
	}
	/* 2. single-layer shapes with one stray hit */
	const shapes: [string, number[]][] = [
		["tresillo (3+3+2)", [0, 6, 12]],
		["son clave", [0, 3, 6, 10, 12]],
		["bossa nova", [0, 3, 6, 10, 13]],
	];
	for (const [nm, hits] of shapes)
	{
		for (let trial = 0; trial < 5; trial++)
		{
			const rot = Math.floor(r() * 16);
			const p = add_noise(hit_vec(hits), 0.2, 0.16, r);
			const stray = [1, 2, 4, 5, 7, 8, 9, 11, 14, 15]
				.find((s) => !hits.includes(s))!;
			p[stray] += 0.5;
			const flat = add_noise(new Array<number>(16).fill(0.5), 0.1,
				0.04, r);
			cases.push({
				tag: "shape+stray",
				expected: nm,
				bands: [flat, rot_arr(p, rot), flat],
			});
		}
	}
	/* 3. negative noise controls (must return "") */
	for (let trial = 0; trial < 30; trial++)
	{
		cases.push({
			tag: "neg-flat",
			expected: "",
			bands: [0, 1, 2].map(() =>
				add_noise(new Array<number>(16).fill(0.5), 0, 0.12, r)),
		});
		cases.push({
			tag: "neg-random",
			expected: "",
			bands: [0, 1, 2].map(() => Array.from({ length: 16 }, () => r())),
		});
	}
	return cases;
}

test("continuous namer beats old binary nameNecklace on perturbed grooves",
	() =>
{
	const suite = build_suite();
	const by_tag = new Map<string, { old_ok: number; new_ok: number;
		n: number }>();
	let old_pos = 0;
	let new_pos = 0;
	let pos_n = 0;
	let old_neg = 0;
	let new_neg = 0;
	let neg_n = 0;

	/* 1. evaluate both namers on the same suite */
	for (const c of suite)
	{
		const o_ok = old_name_bands(c.bands, 16).groove === c.expected;
		const n_ok = name_groove(c.bands, 16).groove === c.expected;
		const st = by_tag.get(c.tag) ?? { old_ok: 0, new_ok: 0, n: 0 };
		st.n++;
		if (o_ok)
			st.old_ok++;
		if (n_ok)
			st.new_ok++;
		by_tag.set(c.tag, st);
		if (c.expected)
		{
			pos_n++;
			if (o_ok)
				old_pos++;
			if (n_ok)
				new_pos++;
		}
		else
		{
			neg_n++;
			if (o_ok)
				old_neg++;
			if (n_ok)
				new_neg++;
		}
	}
	/* 2. assert strong recall and clean negative rejection */
	assert.ok(new_pos > old_pos + 50,
		`expected big recall gain: new ${new_pos}/${pos_n} vs old `
		+ `${old_pos}/${pos_n}`);
	assert.ok(new_pos / pos_n >= 0.98,
		`new recall too low: ${new_pos}/${pos_n}`);
	assert.ok(new_neg / neg_n >= 0.88,
		`new negative reject too low: ${new_neg}/${neg_n}`);
	assert.ok(new_neg >= old_neg,
		`new negative reject regressed: ${new_neg} < ${old_neg}`);
});

test("scale invariance, 0.5x tempo rock, 3/4 waltz, and rotation", () =>
{
	/* 1. arbitrary scale + additive offset on rotated breakbeat */
	const bb = [
		rot_arr(hit_vec([0, 10]), 5).map((x) => 200 + x * 1200),
		rot_arr(hit_vec([4, 12]), 5).map((x) => 0.002 + x * 0.01),
		rot_arr(hit_vec([0, 2, 4, 6, 8, 10, 12, 14]), 5),
	];
	const r_bb = name_groove(bb, 16);
	assert.equal(r_bb.groove, "breakbeat");
	assert.equal(r_bb.rot, 5);
	assert.ok(r_bb.margin > 0.05);
	/* 2. rock / pop beat locked at 0.5x tempo (two bars per 16 steps) */
	const half_rock = [
		hit_vec([0, 4, 8, 12]),
		hit_vec([2, 6, 10, 14]),
		new Array<number>(16).fill(0),
	];
	assert.equal(name_groove(half_rock, 16).groove, "rock / pop beat");
	/* 3. 12-step 3/4 waltz */
	const waltz = [
		rot_arr(hit_vec([0], 12), 4),
		rot_arr(hit_vec([4, 8], 12), 4),
		new Array<number>(12).fill(0),
	];
	const r_waltz = name_groove(waltz, 12);
	assert.equal(r_waltz.groove, "waltz (3/4)");
	assert.equal(r_waltz.rot, 4);
});

test("hysteresis holds locked groove/rotation across brief noise dips", () =>
{
	/* 1. lock onto rock / pop beat at rot=3 */
	const rock = [
		rot_arr(hit_vec([0, 8]), 3),
		rot_arr(hit_vec([4, 12]), 3),
		new Array<number>(16).fill(0),
	];
	const r1 = name_groove(rock, 16);
	assert.equal(r1.groove, "rock / pop beat");
	assert.equal(r1.rot, 3);
	/* 2. symmetric kick accent on beat 3 (step 11) must not flip rot to 11 */
	const rock_acc3 = [
		rot_arr(hit_vec([0, 8], 16, [0.95, 1.05]), 3),
		rot_arr(hit_vec([4, 12]), 3),
		new Array<number>(16).fill(0),
	];
	const r2 = name_groove(rock_acc3, 16, r1.state);
	assert.equal(r2.groove, "rock / pop beat");
	assert.equal(r2.rot, 3);
	/* 3. genuine switch to dembow overrides hysteresis cleanly */
	const dembow = [
		hit_vec([0, 4, 8, 12]),
		hit_vec([3, 6, 11, 14]),
		new Array<number>(16).fill(0),
	];
	const r3 = name_groove(dembow, 16, r2.state);
	assert.equal(r3.groove, "dembow (reggaeton)");
});
