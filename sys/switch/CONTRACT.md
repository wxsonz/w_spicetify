# CONTRACT: sys/switch/

## Job
The switch row in the top bar: one key that shows or hides the HUD, one for the
library strip, and one per preset arrangement of the panes (also Ctrl+Alt+1…4).

## Owns
Per value (no module state): the row and its keys (`.tui-switch` in
`#global-nav-bar`, each key a `data-tui-key`), the tree the keys were last lit
for, and `own`: the last arrangement that is no preset (`<id>:own` in storage).

## Publishes (only through `index.ts`)
- `t_switch_key`: a key on the page: `target` (where its click is heard),
  `set_lit(on)`, `set_hidden(on)`, `remove()`.
- `t_switch_world`: `add_key(label, hint) -> t_switch_key` (appended to the
  row), `dock()` (the row into the top bar if not there), `stop()` (the row off
  the page), `load_own()` / `save_own(text)`, `key_target` (where Ctrl+Alt+1…4
  is heard).
- `t_switch_layout`: what it asks of `sys/layout`: `tree()` (read) and
  `set_tree(tree)` (a request, FLOW-2).
- `switch_make(breaker, world, layout) -> { hud_key, strip_key, sync, dock,
  dispose }`.
  - `hud_key(on_click, active) -> { set_active, remove }`: the HUD's key, the
    first in the row, for `sys/hud` to own as its button; `strip_key`: the same
    for `sys/strip`, the second.
  - `sync()`: light the key of the arrangement shown (after each layout);
    `dock()`: keep the row in the top bar (each tick); `dispose()`.
- `switch_browser_world(owner_id) -> t_switch_world`: the real one.

## Uses
- `core/layout` (`LAYOUT_PRESETS`, `layout_same`, `layout_valid`), `sys/breaker`
  (`on`), through their `index.ts`.

## Behaviours (one test each)
- **B1** The row holds the HUD's key, the strip's, then one key per preset in the
  table's order, then `own`. A click on a preset's key, or Ctrl+Alt+its number (from 1; the
  digit key by its place, `code`, whatever the keyboard layout types), requests
  that preset's tree.
- **B2** `sync` lights the key whose arrangement is shown (`layout_same`) and
  no other; the same tree again writes nothing.
- **B3** An arrangement that is no preset lights `own` and is saved, once per
  change. The `own` key (and the number after the presets') requests the saved
  one; while a preset is shown it stays to go back to. With none saved the key
  is hidden and its number does nothing; saved text that is not a valid tree is
  none.
- **B4** `hud_key` shows the HUD's key, lit as given and by `set_active`; a
  click calls `on_click`; `remove` takes it off. Until asked for it is hidden.
  `strip_key` does the same with the strip's key, and neither asks for a tree.
- **B5** Without Ctrl and Alt, with Shift or Meta, or another key: nothing.
- **B6** `dispose` takes the row off the page.

## Rules here
- Layout's tree is only read; a change is a request (FLOW-2).
- The page is reached only through the world.

## Done when
- `node --test "tests/sys/switch/*.test.ts"` and `make check` pass.
