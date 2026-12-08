# CONTRACT: sys/arrange/

## Job
Turn the user's input into layout requests: the resize handles on the borders
between panes, dragging a pane's title to dock it, and the move keys.

## Owns
Per value (no module state): the handles last placed and the pending frame, the
pane the keys act on, the drags in progress; the handles box (`.tui-handles`),
the drop target (`.tui-drop`), the observer of the panes' sizes. While a title
is dragged: `tui-dragging` on `<html>`, `tui-lifted` on the pane. The sizes
that are not the layout's: `--tui-hud-w` / `-h`, `--tui-player-w` and their
saved values, and Spotify's own sidebar resizer input.

## Publishes (only through `index.ts`)
- `t_arrange_rect`, `t_arrange_seg`, `t_arrange_handle`, `t_arrange_box`,
  `t_arrange_metrics`, `t_arrange_title`, `t_arrange_sidebar`,
  `t_arrange_drop`, `t_arrange_watch`: what it reads and writes on the page.
- `t_arrange_world`: the page as those; `t_arrange_inputs`: what the wiring
  gives the browser world.
- `t_arrange_layout`: what it asks of `sys/layout` (reads and requests only).
- `t_arrange`: `{ soon, watch, dispose }`.
- `arrange_make(breaker, world, layout, dissolver) -> t_arrange`.
  - `soon()`: place the handles on the next frame (after `before_place`);
    `watch(el)`: place them again when this pane's size changes; `dispose()`.
- `arrange_browser_world(owner_id, inputs) -> t_arrange_world`.

## Uses
- `core/layout`, `sys/breaker`, `sys/dissolve` (`play`), `sys/layout` (its
  types), through their `index.ts`.

## Behaviours (one test each)
- **B1** A handle lies on each run of gap between two different panes, around
  the labels drawn on it; the same places are not written twice.
- **B2** A drag on a border sizes exactly the side that has a size of its own,
  and leaves at least 48 px each way; nothing is saved until release.
- **B3** A sidebar column is sized through Spotify's input (within its limits);
  the HUD and player through their property, saved on release; the player's
  height and the last flexible track are never pinned.
- **B4** Double-click lets go of whatever either side had pinned.
- **B5** A title dragged 5 px or more docks on a pane's edge, swaps in its
  middle, docks along a side within 24 px of the window's edge; the tree is set
  only on release; Escape or a cancel sets nothing.
- **B6** Ctrl+Alt+arrow swaps the active pane (the last pointed at or focused)
  with its neighbour, with Shift moves it to that side, Ctrl+Alt+0 restores the
  default.
- **B7** `dispose` removes the handles box, the drop target and every listener
  and mark, also mid-drag; a release afterwards saves and moves nothing.

## Rules here
- Layout's tree and sizes are only read; changes are requests (FLOW-2).

## Done when
- `node --test "tests/sys/arrange/*.test.ts"` and `make check` pass.
