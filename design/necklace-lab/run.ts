// Score necklace front ends end to end on labelled loops: the old Engine as it is, and LabEngine configurations.
//   node design/necklace-lab/run.ts            all scenes × all configs, a table
//   node design/necklace-lab/run.ts quick      a smaller set
import { Engine } from "../../../audio-hud/dsp.ts";
import { FRONT_OLD, LabEngine, view_of, type t_front, type t_view } from "./front.ts";
import { name_groove, type t_name_state } from "./name.ts";
import { GROOVES, render, scene_name, type t_scene } from "./signals.ts";

export type t_score = {
	/* mean F1 of active steps vs truth over the 3 bands, at the best joint rotation (rotation-free: the input side) */
	f1: number;
	/* the view's own rotation is a best one (the downbeat side) */
	rot_ok: boolean;
	/* final groove name is right */
	groove_ok: boolean;
	/* share of the once-a-second views in the last 12 s that name the groove right (stability) */
	groove_share: number;
	groove: string;
};

function f1_of(found: number[], truth: number[]): number
{
	if (!found.length && !truth.length)
		return 1;
	const tp = found.filter((k) => truth.includes(k)).length;
	return found.length + truth.length ? (2 * tp) / (found.length + truth.length) : 0;
}

/* mean F1 over bands at rotation r (found step k is truth step (k + r) mod steps) */
function f1_at(active: number[][], truth: number[][], steps: number, r: number): number
{
	let s = 0;
	for (let b = 0; b < 3; b++)
		s += f1_of(active[b].map((k) => (k + r) % steps), truth[b]);
	return s / 3;
}

export function score_view(v: t_view | null, truth: number[][], groove: string): Omit<t_score, "groove_share">
{
	if (!v)
		return { f1: 0, rot_ok: false, groove_ok: false, groove: "(none)" };
	let best = 0;
	for (let r = 0; r < v.steps; r++)
		best = Math.max(best, f1_at(v.active, truth, v.steps, r));
	return { f1: best, rot_ok: best > 0 && f1_at(v.active, truth, v.steps, 0) >= best - 1e-9, groove_ok: v.groove === groove, groove: v.groove || "(none)" };
}

type t_cfg = { name: string; front: t_front | null; namer: "old" | "new" };

/* the old engine's own necklace (its ring, through the same back half as the lab; neckView itself drops the energies) */
function old_view(e: Engine, st: { off: number; rot: number }): t_view | null
{
	const o = e as unknown as { neck: Float64Array[]; neckSteps: number; bpmLocked: number };
	return o.neck.length && Number.isFinite(o.bpmLocked) ? view_of(o.neck, o.neckSteps, st) : null;
}

/* the new namer on the folded energies: rotation and names come from it; active = its rotation of the old active rule */
function rename(v: t_view | null, st: { prev?: t_name_state }): t_view | null
{
	if (!v)
		return null;
	const r = name_groove(v.energy, v.steps, st.prev);
	st.prev = r.state;
	const rot = (a: number[]): number[] => a.map((_, k) => a[(k + r.rot) % v.steps]);
	const bands = v.raw.map(rot);
	const active = bands.map((a) =>
	{
		const mu = a.reduce((x, y) => x + y, 0) / v.steps;
		return a.map((x, k) => (x >= 0.55 && x > mu + 0.15 ? k : -1)).filter((k) => k >= 0);
	});
	return { ...v, bands, active, names: r.names, groove: r.groove };
}

export function run_scene(s: t_scene, cfg: t_cfg): t_score
{
	const { audio, truth } = render(s);
	const e = cfg.front ? new LabEngine(cfg.front) : new Engine();
	const vst = { off: 0, rot: 0 }, nst: { prev?: t_name_state } = {};
	const base = (): t_view | null => (cfg.front ? (e as LabEngine).lab_view() : old_view(e, vst));
	const view = (): t_view | null => (cfg.namer === "new" ? rename(base(), nst) : base());
	const SEC = 48000 * 2;
	let ok = 0, n = 0;

	for (let i = 0; i < audio.length; i += SEC / 4)
	{
		e.push(audio.subarray(i, Math.min(audio.length, i + SEC / 4)));
		const t_s = (i + SEC / 4) / SEC;
		if (t_s > s.seconds - 12 && Number.isInteger(t_s))
		{
			n++;
			if (view()?.groove === s.groove.name)
				ok++;
		}
	}
	const sc = score_view(view(), truth, s.groove.name);
	return { ...sc, groove_share: n ? ok / n : 0 };
}

const FRONTS: [string, t_front | null][] = [
	["engine (old)", null],
	["lab old", FRONT_OLD],
	["drum bands", { ...FRONT_OLD, bands: "drum" }],
	["+peaks", { ...FRONT_OLD, bands: "drum", fold: "peaks" }],
	["+phase 4s", { ...FRONT_OLD, bands: "drum", fold: "peaks", grid: "phase", decay_s: 4 }],
	["+common floor 1e-4", { ...FRONT_OLD, bands: "drum", fold: "peaks", grid: "phase", decay_s: 4, flux: "common" }],
	["+common floor .1", { ...FRONT_OLD, bands: "drum", fold: "peaks", grid: "phase", decay_s: 4, flux: "common", floor_rel: 0.1 }],
	["+common floor 1", { ...FRONT_OLD, bands: "drum", fold: "peaks", grid: "phase", decay_s: 4, flux: "common", floor_rel: 1 }],
	["+band floor 1/.1/.01", { ...FRONT_OLD, bands: "drum", fold: "peaks", grid: "phase", decay_s: 4, flux: "common", floor_rel: [1, 0.1, 0.01] }],
	["+band floor 1/.01/.01", { ...FRONT_OLD, bands: "drum", fold: "peaks", grid: "phase", decay_s: 4, flux: "common", floor_rel: [1, 0.01, 0.01] }],
	["+band floor 1/1/.01", { ...FRONT_OLD, bands: "drum", fold: "peaks", grid: "phase", decay_s: 4, flux: "common", floor_rel: [1, 1, 0.01] }],
	["+hpss banded", { hpss: "banded", bands: "drum", fold: "peaks", grid: "phase", decay_s: 4, flux: "common" }],
	["+hpss banded+band floor", { hpss: "banded", bands: "drum", fold: "peaks", grid: "phase", decay_s: 4, flux: "common", floor_rel: [1, 0.01, 0.01] }],
	["+hpss full", { hpss: "full", bands: "drum", fold: "peaks", grid: "phase", decay_s: 4, flux: "common" }],
];
export const CONFIGS: t_cfg[] = FRONTS.flatMap(([name, front]) => (["old", "new"] as const).map((namer) => ({ name: `${name} / ${namer}`, front, namer })));

export function scenes(quick: boolean): t_scene[]
{
	const out: t_scene[] = [];
	const base = { seconds: 24, accent3: 1, ghosts: 0, click: 0, seed: 1 };

	for (const g of GROOVES)
		for (const mask of quick ? [0, 2] as const : [0, 1, 2] as const)
			for (const bpm of quick ? [113.4] : [120, 113.4, 92])
				out.push({ ...base, groove: g, bpm, mask });
	/* the hard cases, on the mix */
	for (const g of GROOVES)
		out.push({ ...base, groove: g, bpm: 113.4, mask: 1, accent3: 1.6, ghosts: 2, click: 0.6, seed: 2 });
	return out;
}

if (import.meta.main)
{
	const quick = process.argv[2] === "quick";
	const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
	const sc = scenes(quick);
	const pct = (x: number): string => `${Math.round(x * 100)}%`.padStart(5);
	console.log(`${sc.length} scenes; per config: mean step F1 (rotation-free) · downbeat right · final groove right · groove share over the last 12 s`);
	for (const cfg of CONFIGS.filter((c) => !only || only.split(",").some((o) => c.name.startsWith(o))))
	{
		const t0 = performance.now();
		const r = sc.map((s) => run_scene(s, cfg));
		const mean = (f: (x: t_score) => number): number => r.reduce((a, x) => a + f(x), 0) / r.length;
		console.log(`${cfg.name.padEnd(22)} F1 ${pct(mean((x) => x.f1))}  rot ${pct(mean((x) => +x.rot_ok))}  groove ${pct(mean((x) => +x.groove_ok))}  share ${pct(mean((x) => x.groove_share))}  (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
		if (process.argv.includes("-v"))
			sc.forEach((s, i) => console.log(`   ${scene_name(s).padEnd(48)} F1 ${pct(r[i].f1)} rot ${r[i].rot_ok ? "y" : "n"} → ${r[i].groove}`));
	}
}
