# CONTRACT: core/sheet/

## Job
Write the extension's one stylesheet as text.

## Owns
`SHEET_ICONS`: which glyph replaces which of Spotify's icons (data, FLOW-4: one row per
selector list). The CSS text itself.

## Publishes (only through `index.ts`)
- `t_sheet_inputs`: `id` (the HUD pane's element id), `dot_px` (one dither dot),
  `dissolve_ms`, `hud_h_px`, `hud_w_px`, `player_w_px`, `shifts` (each glyph's measured
  `translate` value, keyed by `sheet_glyph_key`).
- `sheet_css(inputs) -> string`
- `SHEET_ICONS`: rows of `[selector list, codepoint, size_px, extra css?]`.
- `sheet_glyphs() -> {codepoint, size_px}[]`: every glyph the sheet draws, once each.
- `sheet_glyph_key(codepoint, size_px) -> string`
- `SHEET_TINTED`: a selector list: every element a rule draws the page tint
  (`--tui-page-dark`) on.

## Uses
`core/dither` (`dither_css`).

## Behaviours (one test each)
- **B1** For fixed inputs the whole text is `tests/core/sheet/golden.css`, byte for byte.
- **B2** Every row of `SHEET_ICONS` gives a `::before` rule with its glyph, size and extra
  css, and hides Spotify's icon under each of its selectors.
- **B3** `tui-dissolve-in` and `tui-dissolve-out` each have 16 steps and a 100% frame.
- **B4** A different `dot_px`, size, duration or id changes exactly the parts made from it.
- **B5** A different shift changes exactly the `translate` of that glyph's rules.
- **B6** `sheet_glyphs` names every glyph and size the sheet asks a shift for; a shift
  missing from `shifts` throws.
- **B7** The rules that use `--tui-page-dark` are the ones the test names, each on
  elements `SHEET_TINTED` selects: a new use fails until both are brought up to date.

- **B8** The root grid's height and min-height are lengths, no percentage (decisions/008).

## Rules here
- Pure: no DOM, canvas, storage or `devicePixelRatio`; the shell measures and passes in.
- CSS lives in template literals marked `/* css */` (decisions/002); its bytes are what
  Spotify gets, so changing a space there shows in the pin.

## Done when
- `node --test "tests/core/sheet/*.test.ts"` and `make check` pass.
