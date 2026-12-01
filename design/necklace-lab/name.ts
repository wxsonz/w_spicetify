// Continuous template-correlation groove namer for the 3-band rhythm necklace.
// Pure core: takes raw 3xN band energies in any scale/rotation, picks rotation
// and groove jointly via zero-mean cosine similarity, with optional hysteresis.

export type t_name_state = {
	groove: string;
	rot: number;
};

export type t_name_result = {
	names: string[];
	groove: string;
	rot: number;
	score: number;
	margin: number;
	state: t_name_state;
};

/* Tunable thresholds as one table (FLOW-4). */
export const NAME_TUNE = {
	blur: 0.08,           /* ±1 step side-lobe for swing / bin spill */
	min_peak: 1e-6,       /* silence floor on raw band max */
	min_sd_ratio: 0.08,   /* band std / max required to beat flat noise */
	min_contrast: 0.15,   /* (max - mean) / max required */
	joint_min: 0.64,      /* minimum joint (kick + upper) score */
	joint_kick_min: 0.50, /* default kick sub-score floor */
	joint_up_min: 0.52,   /* default upper sub-score floor */
	single_min: 0.74,     /* single-layer fallback floor (stricter vs noise) */
	layer_min: 0.62,      /* per-layer label floor at the chosen rotation */
	euclid_min: 0.78,     /* continuous Euclidean fallback floor */
	hi_weight: 0.90,      /* discount hi band vs mid when matching snare */
	hyst_groove: 0.03,    /* bonus to keep prev groove name */
	hyst_rot: 0.04,       /* bonus to keep prev (groove, rot) */
	hyst_drop: 0.05,      /* survival slack below joint_min when already locked */
} as const;

type t_joint_row = {
	name: string;
	kick: number[];
	upper: number[];
	kick_min?: number;
	up_min?: number;
	mid_only?: boolean;
};

type t_vec_row = {
	name: string;
	hits: number[];
	vec: Float64Array;
};

type t_joint_compiled = t_joint_row & {
	k_vec: Float64Array;
	u_vec: Float64Array;
};

const JOINT_ROWS_16: t_joint_row[] = [
	{ name: "dembow (reggaeton)", kick: [0, 4, 8, 12], upper: [3, 6, 11, 14] },
	{
		name: "four on the floor + backbeat",
		kick: [0, 4, 8, 12],
		upper: [4, 12],
	},
	{ name: "breakbeat", kick: [0, 10], upper: [4, 12] },
	{ name: "rock / pop beat", kick: [0, 8], upper: [4, 12] },
	/* 0.5x tempo lock: two rock/pop bars packed into 16 steps (snare in mid
	 * only, never house off-beat hi-hats at [2, 6, 10, 14]) */
	{
		name: "rock / pop beat",
		kick: [0, 4, 8, 12],
		upper: [2, 6, 10, 14],
		kick_min: 0.58,
		up_min: 0.62,
		mid_only: true,
	},
	/* half-time (or 2x tempo lock of a slow rock/hip-hop groove) */
	{
		name: "half-time",
		kick: [0, 6],
		upper: [8],
		kick_min: 0.50,
		up_min: 0.64,
	},
	{
		name: "half-time",
		kick: [0, 10],
		upper: [8],
		kick_min: 0.50,
		up_min: 0.64,
	},
	{
		name: "half-time",
		kick: [0],
		upper: [8],
		kick_min: 0.45,
		up_min: 0.65,
	},
];

const JOINT_ROWS_12: t_joint_row[] = [
	{ name: "waltz (3/4)", kick: [0], upper: [4, 8] },
	{ name: "compound (6/8)", kick: [0, 6], upper: [3, 9] },
];

const KICK_ROWS_16: [string, number[]][] = [
	["four on the floor", [0, 4, 8, 12]],
	["rock kick (1 & 3)", [0, 8]],
	["breakbeat kick", [0, 10]],
];

const UPPER_ROWS_16: [string, number[]][] = [
	["backbeat", [4, 12]],
	["dembow", [3, 6, 11, 14]],
];

const SHAPE_ROWS_16: [string, number[]][] = [
	["double tresillo", [0, 3, 6, 8, 11, 14]],
	["tresillo (3+3+2)", [0, 6, 12]],
	["habanera", [0, 3, 4, 6, 8, 11, 12, 14]],
	["son clave", [0, 3, 6, 10, 12]],
	["rumba clave", [0, 3, 7, 10, 12]],
	["bossa nova", [0, 3, 6, 10, 13]],
];

function name_euclid(k: number, n: number): number[]
{
	const out: number[] = [];

	for (let i = 0; i < n; i++)
	{
		if (Math.floor((i * k) / n) !== Math.floor(((i - 1) * k) / n))
			out.push(i);
	}
	return out;
}

/* unit-length zero-mean template vector for a hit set on `steps` */
function name_template_vec(hits: number[], steps: number): Float64Array
{
	const v = new Float64Array(steps);
	const mu = hits.length / steps;
	let n2 = 0;

	/* 1. fill zero-mean indicator */
	for (let i = 0; i < steps; i++)
		v[i] = -mu;
	for (const h of hits)
		v[((h % steps) + steps) % steps] += 1;
	/* 2. normalise to unit L2 */
	for (let i = 0; i < steps; i++)
		n2 += v[i] * v[i];
	const inv = n2 > 0 ? 1 / Math.sqrt(n2) : 0;
	for (let i = 0; i < steps; i++)
		v[i] *= inv;
	return v;
}

function name_compile_joint(
	rows: t_joint_row[], steps: number): t_joint_compiled[]
{
	return rows.map((row) => ({
		...row,
		k_vec: name_template_vec(row.kick, steps),
		u_vec: name_template_vec(row.upper, steps),
	}));
}

function name_compile_vecs(
	rows: [string, number[]][], steps: number): t_vec_row[]
{
	return rows.map(([name, hits]) => ({
		name,
		hits,
		vec: name_template_vec(hits, steps),
	}));
}

function name_compile_euclid(steps: number): t_vec_row[]
{
	const out: t_vec_row[] = [];
	const half = steps / 2;

	/* 1. even-step patterns E(k, steps/2) */
	for (let k = 2; k <= half / 2; k++)
	{
		const hits = name_euclid(k, half).map((x) => x * 2);
		out.push({
			name: `E(${k},${half})`,
			hits,
			vec: name_template_vec(hits, steps),
		});
	}
	/* 2. full-step patterns E(k, steps) with odd hits */
	for (let k = 3; k <= half; k++)
	{
		const hits = name_euclid(k, steps);
		if (hits.every((x) => x % 2 === 0))
			continue;
		out.push({
			name: `E(${k},${steps})`,
			hits,
			vec: name_template_vec(hits, steps),
		});
	}
	return out;
}

const JOINT_16 = name_compile_joint(JOINT_ROWS_16, 16);
const JOINT_12 = name_compile_joint(JOINT_ROWS_12, 12);
const KICK_16 = name_compile_vecs(KICK_ROWS_16, 16);
const UPPER_16 = name_compile_vecs(UPPER_ROWS_16, 16);
const SHAPE_16 = name_compile_vecs(SHAPE_ROWS_16, 16);
const EUCLID_16 = name_compile_euclid(16);
const EUCLID_12 = name_compile_euclid(12);

/* zero-mean unit vector for one band; null when flat or silent */
function name_band_vec(a: number[], blur: number): Float64Array | null
{
	const n = a.length;
	const s = new Float64Array(n);
	const z = new Float64Array(n);
	let mu = 0;
	let mx = 0;
	let v2 = 0;

	/* 1. optional circular ±1-step smoothing for swing / bin spill */
	for (let i = 0; i < n; i++)
	{
		const prev = a[(i - 1 + n) % n];
		const next = a[(i + 1) % n];
		s[i] = blur > 0 ? (1 - 2 * blur) * a[i] + blur * (prev + next) : a[i];
		mu += s[i];
		if (s[i] > mx)
			mx = s[i];
	}
	mu /= n;
	/* 2. subtract mean and check contrast against flat noise */
	for (let i = 0; i < n; i++)
	{
		z[i] = s[i] - mu;
		v2 += z[i] * z[i];
	}
	const sd = Math.sqrt(v2 / n);
	if (mx < NAME_TUNE.min_peak
		|| sd < NAME_TUNE.min_sd_ratio * mx
		|| (mx - mu) < NAME_TUNE.min_contrast * mx)
		return null;
	/* 3. normalise to unit L2 */
	const inv = 1 / Math.sqrt(v2);
	for (let i = 0; i < n; i++)
		z[i] *= inv;
	return z;
}

function name_dot_rot(
	z: Float64Array | null, tmpl: Float64Array, rot: number): number
{
	if (!z)
		return 0;
	const n = z.length;
	let sum = 0;

	for (let i = 0; i < n; i++)
		sum += z[(i + rot) % n] * tmpl[i];
	return sum;
}

function name_hyst_bonus(
	name: string, rot: number, prev?: t_name_state): number
{
	if (!prev || !prev.groove || prev.groove !== name)
		return 0;
	return prev.rot === rot ? NAME_TUNE.hyst_rot : NAME_TUNE.hyst_groove;
}

function name_layer_at_rot(
	z: Float64Array | null, b: number, rot: number, steps: number): string
{
	if (!z)
		return "";
	const kit = steps === 16 ? (b === 0 ? KICK_16 : UPPER_16) : [];
	const shapes = steps === 16 ? SHAPE_16 : [];
	const euclids = steps === 16 ? EUCLID_16 : steps === 12 ? EUCLID_12 : [];
	let best_name = "";
	let best_sc = NAME_TUNE.layer_min;

	/* 1. fixed-rotation kit patterns at the chosen downbeat */
	for (const row of kit)
	{
		const sc = name_dot_rot(z, row.vec, rot);
		if (sc > best_sc)
		{
			best_sc = sc;
			best_name = row.name;
		}
	}
	if (best_name)
		return best_name;
	/* 2. rotation-free shapes, then Euclidean */
	for (const row of shapes)
	{
		for (let r = 0; r < steps; r++)
		{
			const sc = name_dot_rot(z, row.vec, r);
			if (sc > best_sc)
			{
				best_sc = sc;
				best_name = row.name;
			}
		}
	}
	if (best_name)
		return best_name;
	best_sc = NAME_TUNE.euclid_min;
	for (const row of euclids)
	{
		for (let r = 0; r < steps; r++)
		{
			const sc = name_dot_rot(z, row.vec, r);
			if (sc > best_sc)
			{
				best_sc = sc;
				best_name = row.name;
			}
		}
	}
	return best_name;
}

/* score bands[0..2] (length `steps`) and return joint groove + rotation */
export function name_groove(
	bands: number[][], steps: number, prev?: t_name_state): t_name_result
{
	const empty: t_name_result = {
		names: ["", "", ""],
		groove: "",
		rot: prev?.rot ?? 0,
		score: 0,
		margin: 0,
		state: { groove: "", rot: prev?.rot ?? 0 },
	};

	if ((steps !== 16 && steps !== 12) || bands.length < 3)
		return empty;
	/* 1. contrast-gated unit vectors for each band */
	const zv = [0, 1, 2].map((b) => name_band_vec(bands[b], NAME_TUNE.blur));
	const [z_lo, z_mid, z_hi] = zv;
	const upper_at = (
		vec: Float64Array, r: number, mid_only = false): number =>
	{
		const ms = name_dot_rot(z_mid, vec, r);
		if (mid_only)
			return ms;
		return Math.max(ms, NAME_TUNE.hi_weight * name_dot_rot(z_hi, vec, r));
	};
	/* 2. score joint (kick, upper) grooves over every rotation */
	const joints = steps === 16 ? JOINT_16 : JOINT_12;
	const best_by_name = new Map<string, {
		raw: number; eff: number; rot: number; tie: number;
	}>();

	for (const g of joints)
	{
		const k_min = g.kick_min ?? NAME_TUNE.joint_kick_min;
		const u_min = g.up_min ?? NAME_TUNE.joint_up_min;

		for (let r = 0; r < steps; r++)
		{
			const ks = name_dot_rot(z_lo, g.k_vec, r);
			const us = upper_at(g.u_vec, r, g.mid_only);
			if (ks < k_min || us < u_min)
				continue;
			const raw = 0.5 * ks + 0.5 * us;
			const eff = raw + name_hyst_bonus(g.name, r, prev);
			const lo_r = bands[0][r];
			const up_r = bands[1][r] + bands[2][r];
			const tie = lo_r - 0.1 * up_r
				+ (prev?.rot === r ? 1e-3 * (lo_r + 1) : 0);
			const cur = best_by_name.get(g.name);
			if (!cur || eff > cur.eff + 1e-4
				|| (Math.abs(eff - cur.eff) <= 1e-4 && tie > cur.tie))
				best_by_name.set(g.name, { raw, eff, rot: r, tie });
		}
	}
	/* 3. pick winning joint groove and margin over runner-up */
	let win_name = "";
	let win = { raw: -1, eff: -1, rot: 0, tie: -Infinity };
	let runner_eff = 0;

	for (const [nm, cand] of best_by_name)
	{
		if (cand.eff > win.eff)
		{
			if (win.eff > runner_eff)
				runner_eff = win.eff;
			win_name = nm;
			win = cand;
		}
		else if (cand.eff > runner_eff)
			runner_eff = cand.eff;
	}
	const floor = prev?.groove && prev.groove === win_name
		? NAME_TUNE.joint_min - NAME_TUNE.hyst_drop
		: NAME_TUNE.joint_min;

	if (win_name && win.raw >= floor)
	{
		const names = [0, 1, 2].map((b) =>
			name_layer_at_rot(zv[b], b, win.rot, steps));
		return {
			names,
			groove: win_name,
			rot: win.rot,
			score: win.raw,
			margin: Math.max(0, win.eff - runner_eff),
			state: { groove: win_name, rot: win.rot },
		};
	}
	/* 4. fallback: single-layer kit, clave/tresillo shapes, or Euclidean */
	const fb_best = new Map<string, { raw: number; eff: number; rot: number }>();
	const record_fb = (nm: string, raw: number, r: number): void =>
	{
		const eff = raw + name_hyst_bonus(nm, r, prev);
		const cur = fb_best.get(nm);
		if (!cur || eff > cur.eff)
			fb_best.set(nm, { raw, eff, rot: r });
	};

	if (steps === 16)
	{
		for (const row of KICK_16)
		{
			for (let r = 0; r < steps; r++)
				record_fb(row.name, name_dot_rot(z_lo, row.vec, r), r);
		}
		for (const row of UPPER_16)
		{
			for (let r = 0; r < steps; r++)
				record_fb(row.name, upper_at(row.vec, r), r);
		}
		for (const row of SHAPE_16)
		{
			for (let b = 0; b < 3; b++)
			{
				for (let r = 0; r < steps; r++)
					record_fb(row.name, name_dot_rot(zv[b], row.vec, r), r);
			}
		}
	}
	const euclids = steps === 16 ? EUCLID_16 : EUCLID_12;
	for (const row of euclids)
	{
		for (let b = 0; b < 3; b++)
		{
			for (let r = 0; r < steps; r++)
			{
				const sc = name_dot_rot(zv[b], row.vec, r);
				if (sc >= NAME_TUNE.euclid_min)
					record_fb(row.name, sc, r);
			}
		}
	}
	let fb_name = "";
	let fb = { raw: -1, eff: -1, rot: 0 };
	let fb_runner = 0;

	for (const [nm, cand] of fb_best)
	{
		if (cand.eff > fb.eff)
		{
			if (fb.eff > fb_runner)
				fb_runner = fb.eff;
			fb_name = nm;
			fb = cand;
		}
		else if (cand.eff > fb_runner)
			fb_runner = cand.eff;
	}
	const fb_floor = prev?.groove && prev.groove === fb_name
		? NAME_TUNE.single_min - NAME_TUNE.hyst_drop
		: NAME_TUNE.single_min;

	if (fb_name && fb.raw >= fb_floor)
	{
		const names = [0, 1, 2].map((b) =>
			name_layer_at_rot(zv[b], b, fb.rot, steps));
		return {
			names,
			groove: fb_name,
			rot: fb.rot,
			score: fb.raw,
			margin: Math.max(0, fb.eff - fb_runner),
			state: { groove: fb_name, rot: fb.rot },
		};
	}
	/* 5. no clear groove: fall back to strongest kick step for rotation */
	let fallback_rot = prev?.rot ?? 0;
	let best_lo = -1;

	for (let r = 0; r < steps; r++)
	{
		if (bands[0][r] > best_lo)
		{
			best_lo = bands[0][r];
			fallback_rot = r;
		}
	}
	return {
		names: ["", "", ""],
		groove: "",
		rot: fallback_rot,
		score: Math.max(0, win.raw, fb.raw),
		margin: 0,
		state: { groove: "", rot: fallback_rot },
	};
}
