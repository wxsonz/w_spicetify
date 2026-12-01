# CONTRACT: design/necklace-lab/

## Job
Measure the rhythm necklace end to end on labelled audio, so changes to it come with numbers. This is a lab, not
product code: audio-hud's migration ports what it proves (see `../necklace-handoff.md`).

## Owns
- `signals.ts`: labelled loops (drums + onset-making maskers) and their truth steps (@opus)
- `front.ts`: the input-side prototype, `LabEngine` and `FRONT_OLD` (@opus)
- `run.ts`, `lab.test.ts`: the scorer, the end-to-end runner, the self-check (@opus)
- `name.ts`, `name.test.ts`: the naming-side prototype (@neon)

## Uses
- `../../../audio-hud/dsp.ts` (read only): `Engine`, `nameNecklace`, `RATE`, `ORATE`. Never edits audio-hud.

## Behaviours
- **B1** `FRONT_OLD` reproduces the old engine's necklace on a plain loop (`lab.test.ts`).
- **B2** The scorer gives the truth F1 1 with the downbeat right, and a rotated truth F1 1 with it wrong (`lab.test.ts`).
- **B3** `name_groove` beats `nameNecklace` on the naming suite (`name.test.ts`).

## Check
`node --test design/necklace-lab/` (fast). The numbers: `node design/necklace-lab/run.ts quick` (~5 min).
