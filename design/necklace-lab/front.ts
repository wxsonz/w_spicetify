// The input side of the rhythm necklace, as a switchable prototype: an Engine subclass that takes the same 2048-point
// spectrum the old necklace uses (onsetFrame) and builds its own necklace from it, while the engine's own tempo and
// beat tracking run unchanged. With FRONT_OLD it reproduces the old necklace, so the lab can check itself against it.
import { Engine, ORATE, RATE, nameNecklace } from "../../../audio-hud/dsp.ts";

export type t_front = {
	/* none: flux of the whole spectrum; full: median-filter HPSS per FFT bin (Fitzgerald 2010); banded: the same on
	   ~64 log-spaced bands */
	hpss: "none" | "full" | "banded";
	/* old: <150 Hz / <2 kHz / <11 kHz; drum: 40-150 Hz / 150 Hz-5 kHz / 5-16 kHz */
	bands: "old" | "drum";
	/* flux: every frame's flux is folded in; peaks: only picked onsets (local max over a moving median), by strength */
	fold: "flux" | "peaks";
	/* old: the engine's integer-BPM grid and anchor; phase: fractional tempo, and the stored pattern moves with the anchor */
	grid: "old" | "phase";
	decay_s: number;
	/* flux floor relative to the frame's mean bin power: 1e-4 = old (quiet bins' dB jumps count fully); higher = an
	   onset counts by how loud it is, not only how sudden (log(1 + x / floor) compression, Böck & Widmer 2013) */
	floor_rel?: number | [number, number, number];
	/* old: each frame's log keeps its own floor (the old prevLog); common: both frames are floored with the current
	   frame's floor, so a jump in the frame's loudness raises the bar for its own quiet bins */
	flux?: "old" | "common";
};

export const FRONT_OLD: t_front = { hpss: "none", bands: "old", fold: "flux", grid: "old", decay_s: 8 };

/* tunables (FLOW-4) */
const T = {
	sub: 4,            /* fine bins per step (old NECK_SUB) */
	med_t: 17,         /* HPSS time median, frames (≈180 ms; centred, so the fold lags 8 frames) */
	med_f: 17,         /* HPSS frequency median, bins */
	med_f_banded: 5,   /* the same for the banded variant, bands */
	n_banded: 64,
	peak_win: 24,      /* moving median for peak picking, frames (≈260 ms) */
	peak_half: 2,      /* local max over ±2 frames */
	peak_delta: 0.05,  /* above the median by at least this (flux units) */
	act_level: 0.55,   /* old active rule: x ≥ 0.55 and x > mean + 0.15, after min-max */
	act_over: 0.15,
};

const BIN_HZ = RATE / 2048;

type t_band_edges = [number, number][]; /* Hz, per band */

function band_edges(kind: t_front["bands"]): t_band_edges
{
	if (kind === "old")
		return [[2 * BIN_HZ, 6.5 * BIN_HZ], [6.5 * BIN_HZ, 85.5 * BIN_HZ], [85.5 * BIN_HZ, 11000]];
	return [[40, 150], [150, 5000], [5000, 16000]];
}

function median(a: ArrayLike<number>): number
{
	const s = Array.from(a).sort((x, y) => x - y);
	return s.length ? s[s.length >> 1] : 0;
}

export type t_view = {
	steps: number;
	/* per band, per step, folded energy before any normalisation, unrotated (step 0 = the grid's bar start) */
	energy: number[][];
	/* the same, min-max normalised */
	raw: number[][];
	/* the same, rotated like the old neckView (step 0 = a strongest kick step without snare) */
	bands: number[][];
	active: number[][];
	names: string[];
	groove: string;
};

/* fold a fine ring onto `steps`, pick the sharpest sub-offset, normalise, rotate, threshold: the old neckView's back half */
export function view_of(neck: Float64Array[], steps: number, st: { off: number; rot: number }): t_view
{
	const R = steps * T.sub;
	const fold = (off: number): number[][] => neck.map((a) => Array.from({ length: steps }, (_, k) =>
	{
		let x = 0;
		for (let j = 0; j < T.sub; j++)
			x += a[(((k * T.sub - off + j) % R) + R) % R];
		return x;
	}));
	let best_off = st.off;
	let best_sh = -1;

	/* 1. sharpest sub-step offset, with the old hysteresis */
	for (let off = 0; off < T.sub; off++)
	{
		let sh = 0;
		for (const a of fold(off))
		{
			let s1 = 0, s2 = 0;
			for (const x of a) { s1 += x; s2 += x * x; }
			sh += s1 > 0 ? s2 / (s1 * s1) : 0;
		}
		if (sh > best_sh * (off === st.off ? 0.97 : 1.03) || best_sh < 0) { best_sh = sh; best_off = off; }
	}
	st.off = best_off;
	/* 2. min-max per band */
	const energy = fold(best_off);
	const raw = energy.map((a) =>
	{
		let lo = Infinity, hi = -Infinity;
		for (const x of a) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
		return a.map((x) => (hi > lo ? (x - lo) / (hi - lo) : 0));
	});
	/* 3. the old rotation: a strongest low step, preferring one without snare, sticky */
	const low = raw[0], mx = Math.max(...low), cand: number[] = [];
	for (let k = 0; k < steps; k++) if (low[k] >= 0.9 * mx) cand.push(k);
	if (!cand.includes(st.rot))
	{
		let bv = Infinity;
		for (const k of cand) { const v = raw[1][k] + raw[2][k]; if (v < bv) { bv = v; st.rot = k; } }
	}
	const bands = raw.map((a) => a.map((_, k) => a[(k + st.rot) % steps]));
	/* 4. the old active rule */
	const active = bands.map((a) =>
	{
		const mu = a.reduce((x, y) => x + y, 0) / steps;
		return a.map((x, k) => (x >= T.act_level && x > mu + T.act_over ? k : -1)).filter((k) => k >= 0);
	});
	const nm = nameNecklace(active, steps);
	return { steps, energy, raw, bands, active, names: nm.names, groove: nm.groove };
}

export class LabEngine extends Engine
{
	cfg: t_front;
	edges: t_band_edges;
	/* HPSS history: linear power per bin (or per band), last med_t frames */
	hist: Float64Array[] = [];
	prev_perc: Float64Array | null = null; /* the previous frame's log spectrum (dB) */
	prev_spec: Float64Array | null = null; /* and its power */
	band_of: Int16Array;        /* bin → banded-HPSS band, -1 = unused */
	band_hz: Float64Array;      /* banded-HPSS band → centre Hz */
	n_bands = 0;                /* banded-HPSS bands actually used */
	o_hist: number[][] = [[], [], []];
	lab: Float64Array[] = [];
	lab_steps = 0;
	lab_p = NaN;
	lab_anchor = NaN;
	lab_seen_beat = NaN;
	lab_rot_rem = 0;
	lab_view_st = { off: 0, rot: 0 };
	frame_i = 0;

	constructor(cfg: t_front)
	{
		super();
		this.cfg = cfg;
		this.edges = band_edges(cfg.bands);
		/* banded HPSS: log-spaced bands from 40 Hz to 16 kHz. Below ~250 Hz a log band is narrower than a bin, so empty
		   bands are dropped (else the frequency median sees zeros round the kick and masks it away); a band's centre
		   is the mean of its bins */
		this.band_of = new Int16Array(1025).fill(-1);
		const raw = new Int16Array(1025).fill(-1);
		for (let k = 2; k <= 683; k++)
			raw[k] = Math.min(T.n_banded - 1, Math.max(0, Math.floor((Math.log((k * BIN_HZ) / 40) / Math.log(16000 / 40)) * T.n_banded)));
		const ids = [...new Set(Array.from(raw).filter((b) => b >= 0))].sort((a, b) => a - b);
		const sum = new Float64Array(ids.length), cnt = new Float64Array(ids.length);
		for (let k = 2; k <= 683; k++)
		{
			const b = ids.indexOf(raw[k]);
			this.band_of[k] = b; sum[b] += k * BIN_HZ; cnt[b]++;
		}
		this.n_bands = ids.length;
		this.band_hz = Float64Array.from(sum, (x, b) => x / cnt[b]);
	}

	/* the engine calls this once per hop with the 2048-point spectrum; ours first, then the engine's own */
	onsetFrame(f2: { pSum: Float64Array; half: number }, total: number): void
	{
		this.lab_frame(f2.pSum, total / f2.half);
		super.onsetFrame(f2 as never, total);
	}

	lab_frame(p: Float64Array, mean_p: number): void
	{
		const cfg = this.cfg;
		const fr = cfg.floor_rel ?? 1e-4;
		const floors = (Array.isArray(fr) ? fr : [fr, fr, fr]).map((x) => Math.max(1e-12, mean_p * x));
		const floor = Math.min(...floors); /* bins outside the three bands */
		const t = this.frame_i++;
		let spec: Float64Array;   /* the spectrum (power) whose flux is the onset function */
		let hz: (i: number) => number;
		let lag = 0;              /* frames between `t` and the frame `spec` belongs to */

		/* 1. what the flux is taken of */
		if (cfg.hpss === "none")
		{
			spec = p.slice(0, 684);
			hz = (i) => i * BIN_HZ;
		}
		else
		{
			const banded = cfg.hpss === "banded";
			const cur = banded ? new Float64Array(this.n_bands) : p.slice(0, 684);
			if (banded)
				for (let k = 2; k <= 683; k++) cur[this.band_of[k]] += p[k];
			this.hist.push(cur);
			if (this.hist.length > T.med_t)
				this.hist.shift();
			if (this.hist.length < T.med_t)
				return;
			const mid = this.hist[T.med_t >> 1];
			const n = mid.length, hw = (banded ? T.med_f_banded : T.med_f) >> 1;
			spec = new Float64Array(n);
			for (let i = 0; i < n; i++)
			{
				const h = median(this.hist.map((f) => f[i]));
				const pc = median(mid.subarray(Math.max(0, i - hw), Math.min(n, i + hw + 1)));
				spec[i] = mid[i] * ((pc * pc) / (h * h + pc * pc + 1e-30));
			}
			hz = banded ? (i) => this.band_hz[i] : (i) => i * BIN_HZ;
			lag = T.med_t >> 1;
		}
		/* 2. flux per band (positive log differences, averaged over the band's bins) */
		/* (each frame's log is taken with its own floor and kept, as the old onsetFrame does with prevLog) */
		const bidx = Array.from(spec, (_, i) => this.edges.findIndex(([lo, hi]) => hz(i) >= lo && hz(i) < hi));
		const fl_of = (i: number): number => (bidx[i] >= 0 ? floors[bidx[i]] : floor);
		const cur_log = Float64Array.from(spec, (x, i) => 10 * Math.log10(x + fl_of(i)));
		const prev = this.prev_perc;
		this.prev_perc = cur_log;
		const prev_spec = this.prev_spec;
		this.prev_spec = spec;
		if (!prev_spec)
			return;
		if (!prev)
			return;
		const fl = [0, 0, 0], cnt = [0, 0, 0];
		const i0 = cfg.hpss === "banded" ? 0 : 2;
		for (let i = i0; i < spec.length; i++)
		{
			const b = bidx[i];
			if (b < 0)
				continue;
			const d = cfg.flux === "common" ? cur_log[i] - 10 * Math.log10(prev_spec[i] + floors[b]) : cur_log[i] - prev[i];
			cnt[b]++;
			if (d > 0)
				fl[b] += d;
		}
		const o = fl.map((x, b) => (cnt[b] ? x / cnt[b] : 0));
		/* 3. what gets folded: every frame's flux, or picked peaks two frames late */
		if (cfg.fold === "flux")
			return this.lab_add(o, this.oCount - lag);
		const v = [0, 0, 0];
		let any = false;
		for (let b = 0; b < 3; b++)
		{
			const h = this.o_hist[b];
			h.push(o[b]);
			if (h.length > T.peak_win + T.peak_half + 1)
				h.shift();
			if (h.length < 2 * T.peak_half + 1)
				continue;
			const c = h.length - 1 - T.peak_half, x = h[c];
			let is_max = true;
			for (let j = c - T.peak_half; j <= c + T.peak_half; j++)
				if (j !== c && h[j] >= x) { is_max = false; break; }
			const thr = median(h.slice(0, c)) + T.peak_delta;
			if (is_max && x > thr) { v[b] = x - thr; any = true; }
		}
		this.lab_add(any ? v : [0, 0, 0], this.oCount - lag - T.peak_half);
	}

	/* fold one frame's values into the bar ring at onset-frame index `at` */
	lab_add(v: number[], at: number): void
	{
		const e = this as unknown as { bpmLocked: number; meter: number; beatFrame: number; neckP: number; neckAnchor: number; rawHist: number[] };
		const bpm = e.bpmLocked;
		if (!Number.isFinite(bpm))
			return;
		const steps = e.meter === 3 ? 12 : 16, R = steps * T.sub;
		let P: number, anchor: number;

		/* 1. the grid */
		if (this.cfg.grid === "old")
		{
			if (!Number.isFinite(e.neckP) || !Number.isFinite(e.neckAnchor))
				return;
			P = e.neckP; anchor = e.neckAnchor;
			if (P !== this.lab_p || steps !== this.lab_steps || !this.lab.length)
				this.lab_reset(P, steps, anchor);
		}
		else
		{
			const near = e.rawHist.filter((b) => Math.abs(b - bpm) < 1.5);
			const bpm_f = near.length >= 4 ? median(near) : bpm;
			P = (60 * ORATE) / bpm_f;
			if (steps !== this.lab_steps || !this.lab.length)
				this.lab_reset(P, steps, Number.isFinite(e.beatFrame) ? e.beatFrame : at);
			if (P !== this.lab_p)
			{ /* keep the current bar phase continuous under the new period */
				const bar0 = (steps / 4) * this.lab_p, bar1 = (steps / 4) * P;
				const x = ((((at - this.lab_anchor) % bar0) + bar0) % bar0) / bar0;
				this.lab_anchor = at - x * bar1;
				this.lab_p = P;
			}
			if (Number.isFinite(e.beatFrame) && e.beatFrame !== this.lab_seen_beat)
			{ /* the beat moved: nudge the anchor (< half a beat) and move the stored pattern with it */
				this.lab_seen_beat = e.beatFrame;
				let d = (((e.beatFrame - this.lab_anchor) % P) + P) % P;
				if (d > P / 2)
					d -= P;
				this.lab_anchor += d;
				const bins = (d / ((steps / 4) * P)) * R + this.lab_rot_rem;
				const k = Math.round(bins);
				this.lab_rot_rem = bins - k;
				if (k)
					for (const a of this.lab)
					{
						const c = Float64Array.from(a);
						for (let i = 0; i < R; i++) a[i] = c[(((i + k) % R) + R) % R];
					}
			}
			anchor = this.lab_anchor;
		}
		/* 2. decay everything, add this frame at its position in the bar */
		const bar = (steps / 4) * P;
		const pos = (((at - anchor) % bar) + bar) % bar;
		const st = Math.floor((pos / bar) * R) % R;
		const dec = Math.exp(-1 / (ORATE * this.cfg.decay_s));
		for (let b = 0; b < 3; b++)
		{
			const a = this.lab[b];
			for (let i = 0; i < R; i++) a[i] *= dec;
			a[st] += v[b];
		}
	}

	lab_reset(P: number, steps: number, anchor: number): void
	{
		this.lab_p = P; this.lab_steps = steps; this.lab_anchor = anchor; this.lab_rot_rem = 0;
		this.lab = [0, 1, 2].map(() => new Float64Array(steps * T.sub));
		this.lab_view_st = { off: 0, rot: 0 };
	}

	lab_view(): t_view | null
	{
		if (!this.lab.length)
			return null;
		return view_of(this.lab, this.lab_steps, this.lab_view_st);
	}
}
