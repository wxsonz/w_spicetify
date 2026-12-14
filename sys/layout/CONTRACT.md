# CONTRACT: sys/layout/

## Job
Apply the saved split tree of the panes to Spotify's root grid.

## Owns
Per value (no module state): the saved tree and pinned sizes (`<id>:layout`, `<id>:sizes`
in storage), `<id>:npv`, the cell of each pane found (`host_cache`), the overlays tagged,
the panes given an orientation, the last grid written and compiled, the pending layout
frame, whether the expanded view was up and what it covered, its stylesheet and the
observer of `<html>`. On the page: `data-tui-overlay`, `data-tui-gone`, `data-tui-orient`,
`data-tui-mini`, `data-tui-fill`, `data-tui-taken` (the grid), `data-tui-glide` (`<html>`); it
also takes off the `--tui-hud-h`, `--tui-hud-w` and `--tui-player-w` a resize set on `<html>`.

## Publishes (only through `index.ts`)
- `t_layout_el` (what it reads and writes on an element), `t_layout_grid` (`{ box, colT,
  rowT, cellAt(col, row) }`, the last compiled grid; B18), `t_layout` (the value below).
- `t_layout_world`: `grid()`, `pane` (the HUD's element), `hud_up()`, `by_id(id)`,
  `grid_area(el)` (computed), `root` (`<html>`), `watch_root(fn)` (calls `fn` with the
  attribute names that changed; returns the undo), `load(name)` / `save(name, text)` (`null`
  removes; `name`: `"layout"`, `"sizes"` or `"npv"`), `expand_npv()` (presses "Expand Now
  Playing view"; `false` without it), `write_css(text)`, `drop_css()`, `gone()` (every element
  with `data-tui-gone`), `npv_changed()`, `applied()` (after each layout, changed or not),
  `sized(el)` (watch this pane's size), `glide(change)` (runs it, the panes gliding there).
- `layout_make(breaker, world, dissolver) -> t_layout`: reads the tree and sizes, makes
  the observer of `<html>`, starts reopening a view saved as up (B16).
  - `apply()` / `soon()`: lay out now / on the next frame. `dispose()`.
  - `set_tree(tree)`: save a valid tree (the default is not stored) and apply it (B19).
  - `tree()`, `sizes()`, `last_grid()`: read-only views (FLOW-1).
  - `pin_size(axis, key, px)`: pin a track and lay out soon, not saved yet (a drag);
    `save_sizes()`; `drop_size(axis, key)`: let a pinned track go, and save (FLOW-2).
  - `host_of(leaf)`: the grid child that carries a pane, or `null`; `npv_takeover()`: the
    expanded view's element while up; `check_npv()`: lay out soon if it came or went; `mark_taken()`.
- `layout_browser_world(owner_id, inputs)`: the real world; adds `#<owner_id>-layout`.

## Uses
- `core/layout`, `sys/breaker` (`guard`, `later`, `next_frame`, `runaway`), `sys/dissolve` (`play`).

## Behaviours (one test each)
- **B1** A saved tree that is not JSON or not valid: the default; sizes not JSON: none.
- **B2** `set_tree` stores a valid tree, unstores the default, ignores an invalid one.
- **B3** `apply` does nothing until the grid is there and tagged `data-tui-grid`.
- **B4** A pane whose host is gone (or the HUD while not up) is left out of the grid.
- **B5** Each pane gets its orientation; the library narrower than 120 px is `mini`; the
  HUD is marked `data-tui-fill` when its row takes the rest.
- **B6** With another layout than the default, Spotify's overlays are tagged (`main`,
  `npv`, `all`) and the sheet places them; with the default, neither. A takeover (`main`,
  `npv`) is tagged even if frames gave it `data-tui-pane` first; any other such child is not.
- **B14** Applying the default after another layout takes every `data-tui-overlay` off;
  with the expanded view up they stay until it closes (it is known by its tag).
- **B7** While the expanded view is up the layout is staged, the panes it covers get
  `data-tui-gone`, it dissolves in, and `npv_changed`; on close they lose the mark and
  dissolve back. The saved tree is not written.
- **B8** The same grid again writes nothing, but `applied` is still called.
- **B9** A change of a `cinema` or `transition` attribute on `<html>`, and `check_npv`
  when the view came or went, lay out on the next frame (one for many).
- **B10** Pinned sizes go into the grid; `pin_size` does not save; `save_sizes` and
  `drop_size` do, and no sizes at all removes the storage.
- **B11** `dispose` stops watching and removes the sheet, every `data-tui-overlay`, `data-tui-gone`,
  `data-tui-orient`, `data-tui-mini`, `data-tui-taken`, `data-tui-glide`, the three size properties.
- **B12** Saved sizes: only finite, positive numbers under a `<pane>:<row|col>` key are kept.
- **B13** While the expanded view is up (any layout), the sheet takes off Spotify's outline round
  it and lets its border labels out of its clip (6 px); on the default it also hides the covered
  panes' frames. Closed, none of that. Off the default the lyrics screen lets its labels out too.
- **B20** After `apply` and `mark_taken` the grid has `data-tui-taken` exactly while a child of it
  is an overlay and a pane (a takeover, framed); the sheet has no `:has()` (decisions/005).
- **B15** `<id>:npv` is "1" while the view is up, absent once closed; written on change.
- **B16** Saved as up at the start: the expand button is looked for every 250 ms and
  pressed once; not if the view is up already or nothing was saved.
- **B17** No button within 10 s: given up.
- **B18** While the view is up, `last_grid().cellAt` gives `right` for each cell of a pane
  it covers (the view is `[3]` grown), so no border lies between them. Closed: as compiled.
- **B19** `set_tree` to another arrangement stores and applies it in `glide`'s change, not
  if disposed by then; to the same one (`layout_same`), or under the expanded view, at once.

## Rules here
- Spotify's nodes are tagged, never moved: only the grid template changes.

## Done when
- `node --test "tests/sys/layout/*.test.ts"` and `make check` pass.
