# CONTRACT: core/palette/

## Job
Read the six ANSI accent colours out of huewire's theme text.

## Owns
Nothing stored: a pure function.

## Publishes (only through `index.ts`)
- `t_palette`: `{ red, green, yellow, blue, magenta, cyan }`, each a CSS colour string, in
  that order.
- `palette_from_theme(text, is_dark) -> t_palette | null`: the accents of the scheme in
  huewire's `/theme` JSON (`ghostty.schemes`), or `null` when there are none.

## Uses
Nothing.

## Behaviours (one test each)
- **B1** When the text is not JSON, has no `ghostty.schemes`, or the chosen scheme's
  `ansi` is not an array of at least 8, then `null` (CODE-11: errors are values).
- **B2** The scheme is `single` when the theme has one; else `dark` or `light` by
  `is_dark`; when that one is missing too, the first scheme there is.
- **B3** Each accent is the bright half (`ansi[n + 8]`) when it is there and not empty, else
  the normal one (`ansi[n]`): red 1, green 2, yellow 3, blue 4, magenta 5, cyan 6.
- **B4** A non-string entry is turned into a string as CSS `setProperty` would
  (`String(x)`).

## Rules here
- Pure: no `fetch`, `matchMedia` or DOM; the shell fetches, reads the colour scheme and sets
  the `--tui-<name>` properties.

## Done when
- `node --test "tests/core/palette/*.test.ts"` and `make check` pass.
