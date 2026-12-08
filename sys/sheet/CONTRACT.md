# CONTRACT: sys/sheet/

## Job
Put the extension's stylesheet on the page: measure and read what `core/sheet`
needs, and own the `<style>` element.

## Owns
Per value (no module state): the main `<style>` (`#<id>-css`).

## Publishes (only through `index.ts`)
- `t_sheet_world`: `measure(codepoint, px)` (the `translate` value that centres
  that glyph), `load_size(name)` (the saved text of `h`, `w` or `pw`, or
  `null`), `add_style(text)` (puts the sheet in the page head; returns the
  undo).
- `t_sheet_opts`: `{ id, dot_px, dissolve_ms }`.
- `t_sheet`: `{ dispose }`.
- `sheet_make(breaker, world, opts) -> t_sheet`: writes the sheet at once.
  (`breaker` is taken like every folder's, though nothing here waits.)
- `sheet_browser_world(owner_id) -> t_sheet_world`: the real one.

## Uses
`core/sheet` (`sheet_css`, `sheet_glyphs`, `sheet_glyph_key`), `sys/breaker`
(its type), through their `index.ts`.

## Behaviours (one test each)
- **B1** Each glyph the sheet draws is measured once, and its shift is in the
  text.
- **B2** A saved size that is not a finite, positive number reads as the default
  (HUD 200 high, 420 wide; player 380 wide).
- **B3** `dispose` removes the element.

## Rules here
- Canvas, storage and the page are reached only through the world.

## Done when
- `node --test "tests/sys/sheet/*.test.ts"` and `make check` pass.
