// Labelled test audio for the necklace lab: drum loops (kick / snare / hat with realistic spectra) under maskers that
// make onsets of their own (chord changes, a syncopated bass, a vocal-like melody), plus the truth steps per band.
// Interleaved stereo Float32 at 48 kHz, the format audio-hud's Engine.push takes.
import { RATE } from "../../../audio-hud/dsp.ts";

export type t_groove = { name: string; kick: number[]; snare: number[]; hat: number[] };

// 16 steps per 4/4 bar, step 0 = beat 1. Names are what the old nameNecklace calls the groove.
export const GROOVES: t_groove[] = [
	{ name: "four on the floor + backbeat", kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14] },
	{ name: "rock / pop beat", kick: [0, 8], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14] },
	{ name: "breakbeat", kick: [0, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14] },
	{ name: "dembow (reggaeton)", kick: [0, 4, 8, 12], snare: [3, 6, 11, 14], hat: [] },
	{ name: "half-time", kick: [0, 6], snare: [8], hat: [0, 2, 4, 6, 8, 10, 12, 14] },
];

export type t_scene = {
	groove: t_groove;
	bpm: number;
	seconds: number;
	/* 0 = drums alone, 1 = a mix, 2 = dense (maskers louder than the drums' mid band) */
	mask: 0 | 1 | 2;
	/* kick on beat 3 (step 8) this much louder than beat 1, when the groove has one there */
	accent3: number;
	/* ghost snares: this many random off-pattern snare hits per bar, at a quarter level */
	ghosts: number;
	/* the kick's beater click (2-4 kHz) level, 0 = none */
	click: number;
	seed: number;
};

export function scene_name(s: t_scene): string
{
	return `${s.groove.name} @${s.bpm} mask${s.mask}${s.accent3 > 1 ? " acc3" : ""}${s.ghosts ? " ghost" : ""}${s.click ? " click" : ""}`;
}

function rng(seed: number): () => number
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

/* add a mono voice into the stereo buffer at frame `start` */
function add(out: Float32Array, start: number, voice: (t: number, i: number) => number, len_s: number): void
{
	const n = out.length >> 1;
	const len = Math.round(len_s * RATE);

	for (let i = 0; i < len && start + i < n; i++)
	{
		if (start + i < 0)
			continue;
		const v = voice(i / RATE, i);
		out[2 * (start + i)] += v;
		out[2 * (start + i) + 1] += v;
	}
}

/* noise, high-passed by differencing `order` times (each difference ≈ +6 dB/oct) */
function hp_noise(r: () => number, order: number): (i: number) => number
{
	const hist = new Float64Array(order + 1);

	return () =>
	{
		let x = r() * 2 - 1;
		for (let k = 0; k < order; k++)
		{
			const d = x - hist[k];
			hist[k] = x;
			x = d * 0.5;
		}
		return x;
	};
}

function kick(out: Float32Array, start: number, gain: number, click: number, r: () => number): void
{
	const nz = hp_noise(r, 2);

	add(out, start, (t) => gain * 0.6 * Math.sin(2 * Math.PI * (50 + 100 * Math.exp(-t * 35)) * t) * Math.exp(-t * 14), 0.25);
	if (click > 0)
		add(out, start, (t) => gain * click * 0.5 * nz(0) * Math.exp(-t * 700), 0.01);
}

function snare(out: Float32Array, start: number, gain: number, r: () => number): void
{
	const nz = hp_noise(r, 1);

	add(out, start, (t) => gain * 0.25 * Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 28), 0.15);
	add(out, start, (t) => gain * 0.5 * nz(0) * Math.exp(-t * 22), 0.2);
}

function hat(out: Float32Array, start: number, gain: number, r: () => number): void
{
	const nz = hp_noise(r, 3);

	add(out, start, (t) => gain * 0.35 * nz(0) * Math.exp(-t * 90), 0.05);
}

/* a harmonic note with a short attack: `h` harmonics falling as 1/k, optional vibrato */
function note(out: Float32Array, start: number, f: number, len_s: number, level: number, h: number, vib: number): void
{
	add(out, start, (t) =>
	{
		const env = Math.min(1, t / 0.008) * Math.min(1, (len_s - t) / 0.03);
		const ph = 2 * Math.PI * f * t + (vib ? (vib * Math.sin(2 * Math.PI * 5.5 * t)) / 5.5 : 0);
		let v = 0;
		for (let k = 1; k <= h; k++)
			v += Math.sin(k * ph) / k;
		return level * env * v;
	}, len_s);
}

export type t_rendered = { audio: Float32Array; truth: number[][]; steps: number };

export function render(s: t_scene): t_rendered
{
	const n = Math.round(s.seconds * RATE);
	const out = new Float32Array(n * 2);
	const r = rng(s.seed);
	const step = (60 / s.bpm / 4) * RATE;
	const bars = Math.ceil(n / (16 * step));
	const g = s.groove;
	const CHORDS = [[261.63, 329.63, 392.0], [196.0, 246.94, 293.66], [220.0, 261.63, 329.63], [174.61, 220.0, 261.63]];
	const BASS = [65.41, 49.0, 55.0, 43.65];
	const ML = [0, 0.3, 0.75][s.mask];

	for (let b = 0; b < bars; b++)
	{
		const at = (k: number): number => Math.round((b * 16 + k) * step);
		/* 1. drums */
		for (const k of g.kick)
			kick(out, at(k), k === 8 ? s.accent3 : 1, s.click, r);
		for (const k of g.snare)
			snare(out, at(k), 1, r);
		for (const k of g.hat)
			hat(out, at(k), 1, r);
		for (let i = 0; i < s.ghosts; i++)
		{
			const k = Math.floor(r() * 16);
			if (!g.snare.includes(k))
				snare(out, at(k), 0.25, r);
		}
		if (!ML)
			continue;
		/* 2. chords change on beats 1 and 3, bass on a syncopated eighth figure, melody on random sixteenths */
		const c = CHORDS[b % 4];
		for (const half of [0, 8])
			for (const f of c)
				note(out, at(half), f, 8 * step / RATE, 0.05 * ML, 5, 0);
		for (const k of [0, 3, 6, 10, 13])
			note(out, at(k), BASS[b % 4] * (r() < 0.3 ? 1.5 : 1), 2.5 * step / RATE, 0.25 * ML, 6, 0);
		for (let k = 0; k < 16; k += 1 + Math.floor(r() * 3))
		{
			const f = 220 * 2 ** (Math.floor(r() * 12) / 12) * (r() < 0.5 ? 1 : 2);
			const jitter = Math.round((r() - 0.5) * 0.03 * RATE);
			note(out, at(k) + jitter, f, (1 + Math.floor(r() * 3)) * step / RATE, 0.12 * ML, 8, 0.4);
		}
	}
	return { audio: out, truth: [g.kick, g.snare, g.hat], steps: 16 };
}
