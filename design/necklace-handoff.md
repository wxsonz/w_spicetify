# Necklace handoff: making the rhythm necklace detect reliably (2026-12-01)

> **Moved out of this repo's code (2026-12-09).** This note is audio-hud's, and audio-hud has applied it
> (`b318592` necklace redesign, `a81586e` namer). The lab it describes, `design/necklace-lab/`, imported the old
> `audio-hud/dsp.ts`, which no longer exists, so it was removed; it is in this repo's history at `c386feb`.
> The note itself moves to audio-hud's `docs/` next.

For the audio-hud migration owner. **Apply after the `dsp/engine` port has passed its golden tests**, as a separate
change. The port must match the old output first (PROOF-3); this note changes that output on purpose.
Written by the spicetify-theme team. Nothing in `../audio-hud` or `../audio-hud@code-book` was edited.

The lead's complaint: "rhythm necklace can't really detect anything reliably". On screen it showed
`low 6 hits mid 5 hits`, with no names.

## The lab (where the numbers come from)

`design/necklace-lab/` in this repo. It imports `../audio-hud/dsp.ts` read-only and runs on node 26 with no build step.
- `signals.ts`: labelled loops. Kick (pitch sweep plus optional beater click), snare (185 Hz body plus high-passed
  noise) and hat (strongly high-passed noise). Maskers that make onsets of their own: chord changes on beats 1 and 3,
  a syncopated bass, a vocal-like melody on random sixteenths with ±15 ms jitter. Truth steps per band.
- `front.ts`: input-side prototype. `LabEngine` extends `Engine` and overrides `onsetFrame` (the same 2048-point
  spectrum), so tempo and beat tracking stay the engine's own. `FRONT_OLD` reproduces the old necklace, which is
  the lab's self-check.
- `name.ts` / `name.test.ts`: naming-side prototype (see "Naming side").
- `run.ts`: end to end. `node design/necklace-lab/run.ts quick [-v] [--only=<config prefix>]`.

Metrics, per scene:
- **step F1:** active steps against truth, mean over the 3 bands, at the best joint rotation. This is input-side
  quality on its own.
- **downbeat:** the chosen rotation is a best one.
- **groove:** the final name is right.
- **share:** the fraction of once-a-second views in the last 12 s that name it right. This is what the user sees.

Quick set: 15 scenes. 5 grooves (four-on-floor + backbeat, rock, breakbeat, dembow, half-time) × {drums alone, dense
mix} at 113.4 BPM, plus 5 hard cases: accented beat 3, 2 ghost snares per bar, kick click.

## End-to-end results (quick set)

| input side / naming | step F1 | downbeat | groove | share | cost (s per 360 s of audio) |
|---|---|---|---|---|---|
| old engine / old naming (today) | 51 % | 60 % | 13 % | 8 % | 23 |
| lab, old settings / old (self-check, `lab.test.ts`) | 51 % | 60 % | 13 % | 8 % | 27 |
| old engine / **new naming** | 51 % | 60 % | 20 % | 22 % | 23 |
| drum bands / new | 52 % | 67 % | 20 % | 25 % | 29 |
| + peak-picked fold / new | 54 % | 67 % | 20 % | 21 % | 29 |
| + phase grid, 4 s decay / new | 54 % | 73 % | 27 % | 31 % | 29 |
| + common-floor flux / new | 59 % | 87 % | 33 % | 42 % | 28 |
| + common-floor flux, `floor_rel` 1 / new | 46 % | 80 % | 47 % | 47 % | 28 |
| + common-floor flux, per-band floor 1 / 0.01 / 0.01 / new | 57 % | 87 % | **53 %** | **54 %** | 29 |
| + full-bin HPSS (common floor 1e-4) / new | 65 % | 67 % | 40 % | 43 % | **115** |
| + band-wise HPSS, empty bands kept (common floor 1e-4) / new | 57 % | 47 % | 13 % | 13 % | 29 |
| + band-wise HPSS, empty bands dropped (common floor 1e-4) / new | 58 % | 60 % | 27 % | 32 % | 29 |
| + band-wise HPSS, empty bands dropped, per-band floor / new | 56 % | 53 % | 20 % | 24 % | 29 |

Recommended (cheap, no HPSS): **drum bands + peak-picked fold + phase grid + common-floor flux with a per-band floor
(1 / 0.01 / 0.01) + new naming**. On the synthetic set that's groove share 8 % → 54 % at about the same cost. Both halves are needed: the new
naming alone gets 22 %, and the best new input side with the old naming 27 %.

Correction: an earlier version of this table, and the room message at 23:31, had all lab rows on common-floor flux
by accident. My copy of `onsetFrame` floored the previous frame with the current frame's floor. The self-check test
caught it, and those rows are now labelled. The 47 % holds, but it comes from two changes (flux definition + floor
level), not one.

These are synthetic loops. Real tracks will score differently. Re-run on clips recorded from `/pcm` before tuning
further (not done yet).

## Input side: what to change in `dsp/engine/engine_rhythm.ts` (old `onsetFrame` / `neckAdd`)

1. **Drum bands**: 40–150 Hz / 150 Hz–5 kHz / 5–16 kHz, instead of <150 Hz / <2 kHz / <11 kHz (`dsp.ts:551`, `K` at
   `:545`). The old mid band is mostly vocals and chords and misses the snare's 2–5 kHz crack, and the old high band
   stops below the hats.
2. **Flux against one floor per frame, at the frame's loudness** (`dsp.ts:545-552`). Old: each frame's log is
   taken with its own floor (`total/half × 1e-4`, 40 dB under the mean bin power) and kept in `prevLog`. A quiet
   bin then reads a big dB jump whenever the frame gets louder, so the 5-bin low band showed "hits" on the snare
   steps (lab, rock beat, drums alone: `low #...#o..#...#o..`). Change: floor both frames with the **current**
   frame's floor (`flux: "common"`: share 31 → 42 %), and **floor each band on its own**: low at the mean bin power,
   mid and high 20 dB under it (`floor_rel: [1, 0.01, 0.01]`: → 54 %, step F1 57 %). One floor of 1 for all bands
   gets 47 %, but it crushes the 0.5–5 kHz snare noise while the kick's 150 Hz sweep stays bright, so the kick wins
   the mid band (@neon's dump: mid 1.87 at kick vs 1.14 at snare). Starting mid at ~220–250 Hz may help too.
   Untested.
3. **Fold picked onsets, not raw flux**: per band, a local max over ±2 frames above a ~260 ms moving median plus 0.05.
   Add the excess at the peak's own frame index, not "now". That gives a sharper pattern and a better downbeat.
4. **Phase grid**:
   - a fractional tempo (median of `rawHist` within 1.5 BPM of `bpmLocked`) instead of the integer `bpmLocked`;
   - when the beat anchor moves, rotate the stored ring by the same amount (old: `neckAnchor += d` at `:864` moves
     the grid under the stored hits and smears them);
   - when the period changes, re-anchor so the bar phase stays continuous, instead of wiping the ring (`:571`);
   - decay 4 s instead of 8 s.
5. **HPSS: not yet.**
   - Full-bin median filtering (Fitzgerald 2010) gives the best step F1 (65 %), but as prototyped (683 sorts of a
     17-wide median per frame) it costs ~25 % of a core. It needs a running or selection median first.
   - The band-wise variant is cheap but wrecked the downbeat (47 %). Cause (found by @neon): below ~250 Hz a 64-way
     log band is narrower than an FFT bin, so most low bands were empty, and the 5-wide frequency median saw zeros
     round the kick and masked it away. With empty bands dropped: downbeat 60 %, share 32 %. Still below the no-HPSS
     input side, and worse with the per-band floor (24 %), so not recommended yet.
   - If added later, fold at frame index `oCount − 8`: the centred median delays the fold, not the step.

Tunables (FLOW-4: one table, as `T` in `front.ts`):

| name | value | meaning |
|---|---|---|
| bands | 40–150 / 150–5000 / 5000–16000 Hz | low / mid / high |
| flux | common | both frames floored with the current frame's floor |
| floor_rel | 1 / 0.01 / 0.01 (low / mid / high) | flux floor relative to the frame's mean bin power |
| peak_half | 2 frames | local-max half width |
| peak_win | 24 frames (≈260 ms) | moving-median window |
| peak_delta | 0.05 | margin over the median |
| decay_s | 4 | necklace memory |
| bpm window | ±1.5 BPM, ≥ 4 raw values | fractional-tempo median |

**Not the necklace's fault, found on the way: the tempo tracker locks dembow at 152 BPM instead of 113.4** (4/3, the
tresillo pulse). The meter detector also flips 4/4 loops to 3 (dembow in the dense mix; four-on-floor with accent,
ghosts and click, found by @neon), which makes the necklace 12 steps and no 4/4 groove can match. No necklace can
recover from a wrong tempo or meter. That's for `updateTempo` / `tempoScores` / the meter guess, a separate change,
but these scenes are in the lab to show it.

## Naming side: what to change in `dsp/theory/theory_rhythm.ts`

Prototype and tests: `design/necklace-lab/name.ts` and `design/necklace-lab/name.test.ts` (`node --test design/necklace-lab/name.test.ts`: 3/3 pass).

### Why the old naming wastes good input

In `dsp.ts:604-621` and `theory_rhythm.ts:64-128`, continuous step energies are collapsed to a binary `active` list before matching:
1. **Min-max + hard cutoff (`x >= 0.55 && x > mu + 0.15`):** one accented beat drops weaker beats below `0.55`; dense 8th/16th patterns raise `mu` so nothing passes; an empty band (e.g. dembow's hat) stretches its noise floor to `0..1` and emits spurious hits.
2. **Single-band rotation (`dsp.ts:611-616`):** step 0 comes solely from the loudest low-band step (`>= 0.9 * mx`). Any louder beat-3 kick or syncopated bass rotates the bar off-downbeat and breaks every fixed-step kit rule (`[0, 10]`, `[4, 12]`, `[8]`, `[3, 6, 11, 14]`).
3. **Strict binary rules:** `backbeat` rejects on kick-click bleed in mid (`!has(0, 8)` at `theory_rhythm.ts:79`); `half-time snare` breaks on one stray hit (`a.length <= 2` at `:83`); `SHAPES` requires `rotJac >= 0.8` (one stray hit kills tresillo: `3/4 = 0.75`); `euclid` requires `>= 0.99`.

### Replacement contract (pure core, `SHAPE-5`)

Replace `theory_name_necklace(active, steps)` (and the low-band rotation in `neckView`) with:

```ts
name_groove(bands: number[][], steps: number, prev?: t_name_state)
  -> { names: string[]; groove: string; rot: number; score: number; margin: number; state: t_name_state }
```

- **Input:** `bands` = `3 × steps` **un-normalised** folded step energies (`fold(best_off)` before min-max), so the contrast gate can reject flat/empty bands instead of amplifying noise. Works for `steps = 16` (4/4) and `steps = 12` (3/4, 6/8).
- **Method:** optional ±1-step circular smoothing (`blur = 0.08`) for swing/bin spill → contrast gate (`sd / max` and `(max - mean) / max`) → zero-mean unit L2 vector per band → cosine correlation of joint `(kick, upper)` templates across all `steps` rotations. `mid` gets full weight and `hi` is discounted (`hi_weight = 0.90`) for snare templates; the 0.5× rock row (`kick [0,4,8,12]`, `upper [2,6,10,14]`) is `mid_only: true` so house off-beat hi-hats don't collide. Equal symmetric rotations tie-break on `low[r] - 0.1 * (mid[r] + hi[r])` plus `prev` hysteresis (`hyst_rot`, `hyst_groove`, `hyst_drop`). Single-layer kit, clave/tresillo shapes, and continuous Euclidean `E(k, n)` act as a stricter fallback (`single_min = 0.74`, no solo 1-hit fallback to avoid random-noise false positives).

### Tunables (`FLOW-4`, `NAME_TUNE` in `design/necklace-lab/name.ts`)

| name | value | meaning |
|---|---|---|
| `blur` | `0.08` | circular ±1-step smoothing weight for swing / bin spill |
| `min_peak` | `1e-6` | raw band silence floor |
| `min_sd_ratio` | `0.08` | minimum `sd / max` to treat band as non-flat |
| `min_contrast` | `0.15` | minimum `(max - mean) / max` |
| `joint_min` | `0.64` | minimum joint `(kick + upper)` cosine score |
| `joint_kick_min` | `0.50` | default kick cosine floor (overridable per template row) |
| `joint_up_min` | `0.52` | default upper cosine floor (overridable per template row) |
| `single_min` | `0.74` | single-layer fallback cosine floor |
| `layer_min` | `0.62` | per-layer label floor at the chosen rotation |
| `euclid_min` | `0.78` | continuous Euclidean fallback floor |
| `hi_weight` | `0.90` | `hi`-band discount vs `mid` for snare matching |
| `hyst_groove` | `0.03` | hysteresis bonus to keep `prev.groove` |
| `hyst_rot` | `0.04` | hysteresis bonus to keep `(prev.groove, prev.rot)` |
| `hyst_drop` | `0.05` | survival slack below threshold once locked |

### Isolated naming benchmark (`design/necklace-lab/name.test.ts`)

On 225 synthetic band-vector cases (5 grooves × 6 degradations × 5 random rotations, 15 clave+stray cases, 60 flat/random negative controls), `name_groove` vs old `nameNecklace`:
- **Positive recall:** `85/165 (51.5 %)` → `163/165 (98.8 %)` (all 5 perturbations — uneven velocity, accented off-1 kick, 0.6× kick-click bleed into mid, ghost+bleed, 65/35 swing spill — rose to 25/25).
- **Negative reject:** `51/60 (85.0 %)` → `58/60 (96.7 %)` (`neg-flat` 30/30, `neg-random` 28/30).
- Also pins scale/offset invariance, 0.5× rock without house-hat collision, 12-step waltz, and hysteresis stability.

Note: isolated band-vector accuracy is an upper bound; real end-to-end accuracy is bounded by the input side and tempo/meter lock (47 % on the synthetic audio quick set above).

## Tests to bring along

- From the lab: `signals.ts` loops as fixtures. The end-to-end bar: groove share on the quick set at or above the
  numbers above, and the self-check (lab old settings ≈ old engine).
- From `name.test.ts`: the naming suite (perturbations, negative controls).
