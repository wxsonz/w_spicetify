# CONTRACT: core/dither/

## Job
Draw an 8×8 Bayer ordered dither as CSS image text.

## Owns
Nothing stored: pure functions; the shell keeps any cache.

## Publishes (only through `index.ts`)
- `t_dither_kind`: `"fade"` (filled at the top, nothing at the bottom), `"rise"` (the
  dots of each level over a band of its own), or a number in 0..1: even coverage.
- `dither_matrix() -> number[][]`: the 8×8 Bayer index matrix, a fresh copy, values 0..63.
- `dither_css(kind, fill, dot_px) -> string`: a CSS image, `url("data:image/svg+xml,…")`,
  of SVG with no viewBox and % heights, so it fits any box. One dot is `dot_px` CSS px
  square, painted `fill`; one 8×8 cell is `8 * dot_px` square.

## Uses
Nothing.

## Behaviours (one test each)
- **B1** The matrix holds each of 0..63 exactly once; a dot's threshold is
  `(index + 0.5) / 64`.
- **B2** When `kind` is a number `k`, then one pattern holds exactly the dots whose
  threshold is `< k`: `0` holds none, `1` holds all 64.
- **B3** When `kind` is `"fade"`, then the dots of threshold `t` cover the band from the top
  down to `1 − t` of the height (64 bands, none empty).
- **B4** When `kind` is `"rise"`, then the dots of threshold `t` cover the band from `t`,
  `1 − t` high; a level whose band height is `≤ 0` is left out.
- **B5** The output is `url("data:image/svg+xml,` + the URI-encoded SVG + `")`, and the
  dot size and fill appear in the SVG as given.

## Rules here
- Pure: no DOM, `devicePixelRatio` or clock: the shell computes `dot_px` and passes it.
- Numbers print as JavaScript prints them; band edges in % to 3 decimals (as before).

## Done when
- `node --test "tests/core/dither/*.test.ts"` and `make check` pass.
