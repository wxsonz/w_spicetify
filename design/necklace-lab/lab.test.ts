// The lab checks itself: its scorer, and that FRONT_OLD really is the old necklace (else every comparison is off).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run_scene, score_view } from "./run.ts";
import { FRONT_OLD } from "./front.ts";
import { GROOVES } from "./signals.ts";

test("scorer: the truth itself scores F1 1 with the downbeat right; a rotated truth scores F1 1 with it wrong", () =>
{
	const truth = [[0, 8], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14]];
	const v = (active: number[][]) => ({ steps: 16, energy: [], raw: [], bands: [], active, names: [], groove: "x" });
	assert.deepEqual(score_view(v(truth), truth, "x"), { f1: 1, rot_ok: true, groove_ok: true, groove: "x" });
	const rot = truth.map((a) => a.map((k) => (k + 4) % 16));
	const s = score_view(v(rot), truth, "y");
	assert.equal(s.f1, 1);
	assert.equal(s.rot_ok, false);
});

test("self-check: the lab with FRONT_OLD matches the old engine's necklace on a plain loop", () =>
{
	const s = { groove: GROOVES[0], bpm: 120, seconds: 16, mask: 0 as const, accent3: 1, ghosts: 0, click: 0, seed: 1 };
	const old = run_scene(s, { name: "engine", front: null, namer: "old" });
	const lab = run_scene(s, { name: "lab", front: FRONT_OLD, namer: "old" });
	assert.ok(Math.abs(old.f1 - lab.f1) < 0.1, `F1 engine ${old.f1} lab ${lab.f1}`);
	assert.equal(lab.groove, old.groove);
});
