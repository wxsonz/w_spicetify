# CONTRACT: sys/quiet/

## Job
Keep the pointer's passing over Home's shortcut tiles from Spotify's own hover
handlers. At each tile they draw the whole of Home again to change its colour,
which is the stutter there (decisions/007). The tiles' highlight and play
button are CSS and stay; so do click, right click, drag and the keyboard.

## Owns
Nothing between two events (no module state, CODE-5).

## Publishes (only through `index.ts`)
- `t_quiet_ends`: the two elements an event is about: `at` (its target) and
  `other` (where the pointer came from or went to), each possibly none.
- `t_quiet_world`: `target` (where the page's events are heard before Spotify
  hears them), `ends(event) -> t_quiet_ends`, `is_tile(node) -> boolean` (the
  node is in the tiles' grid), `resend(event, at)` (an event of the same kind
  on `at`, with no other end).
- `quiet_make(breaker, world) -> { dispose }`.
- `quiet_browser_world() -> t_quiet_world`: the real one. The grid is the
  section of `[data-testid="home-page"]` that holds a
  `[data-testid="shortcut-background"]`; events are heard on `window`, in the
  capture phase.

## Uses
- `sys/breaker` (`on`), through its `index.ts`.

## Behaviours (one test each)
- **B1** A `mouseover`, `mouseout`, `pointerover` or `pointerout` at a node in
  the tiles goes no further: Spotify does not hear it.
- **B2** One at a node outside the tiles whose other end is in them (the
  pointer crosses the grid's edge) goes no further either, and is sent again
  on the same node with no other end. To Spotify the pointer left for nowhere
  and came back from nowhere: what was hovered outside is told it is left, and
  no tile is told anything.
- **B3** Every other event passes as it is: with both ends outside the tiles,
  with no other end (so the ones sent again pass), and of any other kind
  (a click on a tile is heard).
- **B4** `dispose` stops none from then on.

## Rules here
- Spotify's nodes and handlers are not touched: only what reaches them.
- The page is reached only through the world.
- No guard with a call limit on these listeners: a fast pointer is no runaway.

## Done when
- `node --test "tests/sys/quiet/*.test.ts"` and `make check` pass.
