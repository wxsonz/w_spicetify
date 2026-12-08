# CONTRACT: core/colour/

## Job
Read, mix and write CSS colours, and turn a gradient into a two-colour dither choice.

## Owns
Nothing stored: pure functions.

## Publishes (only through `index.ts`)
- `t_rgba`: `[r, g, b, a]`, channels 0..255, alpha 0..1 (FLOW-6: plain data).
- `t_ramp`: `{ kind: "fade" | "rise", dot: string, bg: string }`: which dither, with the
  CSS colour of its dots and of the fill under them.
- `colour_parse(c) -> t_rgba`: the first `rgb()` / `rgba()` in a string, or an array.
- `colour_over(top, bottom) -> t_rgba`: `top` composited over `bottom` (source-over).
- `colour_css(c) -> string`: `rgba(r,g,b,a)`, channels rounded, alpha to 3 decimals.
- `colour_first_gradient(text) -> string`: the first `linear-gradient(…)`, brackets
  balanced, or `""`.
- `colour_gradient_ends(gradient) -> [t_rgba, t_rgba] | null`: the first and last stop of
  a top-to-bottom gradient with at least two `rgb()` / `rgba()` stops, else `null`.
- `colour_ramp(c0, c1, base) -> t_ramp`: a gradient from `c0` (top) to `c1` (bottom) over
  the fill `base`, as dots of one colour on the other.

## Uses
Nothing.

## Behaviours (one test each)
- **B1** `colour_parse` reads `rgb(1, 2, 3)`, `rgba(1, 2, 3, 0.5)`, `rgb(1 2 3 / 0.5)`; a
  missing alpha is 1. An array of 4 is returned as it is; of 3, with alpha 1 added. A string
  with no `rgb(`/`rgba(` reads as opaque black `[0, 0, 0, 1]` (as before; noted in B's report).
- **B2** `colour_over` mixes by alpha (`a = at + ab·(1 − at)`); when both are (nearly)
  transparent (`a < 0.001`), then `[0, 0, 0, 0]`.
- **B3** `colour_css` rounds channels and prints alpha with at most 3 decimals:
  `rgba(1,2,3,0.5)`.
- **B4** `colour_first_gradient` returns the first `linear-gradient(…)` with nested
  brackets kept; none, or brackets never closed: `""`.
- **B5** `colour_gradient_ends`: no angle, `to bottom` or `180deg` is top-to-bottom; any
  other `to …` or angle, or fewer than two colour stops: `null`. A leading
  `in <space>,` is skipped.
- **B6** `colour_ramp`: when the top over the base is at least as opaque as the bottom, then
  `fade` with the top's dots on the bottom's colour; else `rise` with the bottom's dots on
  the top's colour.

## Rules here
- Pure: no DOM (`getComputedStyle` reads stay in the shell).

## Done when
- `node --test "tests/core/colour/*.test.ts"` and `make check` pass.
