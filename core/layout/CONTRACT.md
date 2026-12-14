# CONTRACT: core/layout/

## Job
Turn a split tree of the five panes into the cells and tracks of one CSS grid.

## Owns
Nothing stored: pure functions over the trees and sizes it is given.

## Publishes (only through `index.ts`)
- `LEAVES`, `AREA`, `NUM`, `LAYOUT_DEFAULT`: the panes (`lib main right hud player`), the
  grid area name and the `[n]` number of each, and Spotify's own arrangement as a tree.
  All frozen, typed read-only (FLOW-1).
- `LAYOUT_PRESETS`: the arrangements to switch between, each a `t_preset` (`name`,
  `tree`): `spotify` (the default), `shelf`, `deck`. Frozen.
- `t_leaf`, `t_tree`, `t_box`, `t_track`, `t_sizes`, `t_edge`, `t_compiled`, `t_preset`
  (types; a tree's nodes are read-only: every function returns a new tree).
- `layout_valid(x) -> boolean`: x is a tree holding each pane exactly once.
- `layout_prune(tree, keep) -> t_tree | null`: the tree without the panes `keep` refuses.
- `layout_moved(tree, id, target, edge) -> t_tree`: `id` docked on `edge` (`l r t b`) of
  `target` (a pane, or `null` for the whole window), or swapped with it (`edge = "swap"`).
- `layout_compile(tree, sizes) -> t_compiled`: each pane's box on a lattice of halvings, the
  column and row tracks, which pane each cell holds, and the `grid-template` text.
- `layout_same(a, b) -> boolean`: the two trees are one arrangement.
- `layout_takeover(compiled) -> { box, covers } | null`: where the expanded now-playing
  view goes, and the panes it covers.
- `layout_staged(tree) -> t_tree`: the arrangement while that view is up (stage mode), to
  be compiled in the saved tree's place and never stored.
- `layout_grid_area(compiled, box) -> string`: a box as `grid-area` lines (after the
  banner and nav rows).

## Uses
Nothing.

## Behaviours (one test each)
- **B1** When a tree holds every pane once, then it is valid; a missing, repeated or unknown
  pane, or a node that is not `h`/`v`, is not.
- **B2** When `keep` refuses a pane, then its parent split is replaced by the other side; when
  it refuses all, then `null`.
- **B3** When a pane is docked beside another, then it is split off from where it was and
  placed on that side; docked with `null`, it runs along the whole window side.
- **B4** When two panes swap, then only those two leaves trade places; a swap with no
  target (`null`) returns the tree unchanged.
- **B5** When a track is spanned exactly by a pane that takes the rest along that axis, then it
  is `minmax(0, 1fr)`; else `auto`; a size pinned in `sizes` for its owner makes it `<n>px`.
- **B6** When no track on an axis takes the rest, then the HUD's track does (marked `filled`),
  else the last `auto` one; pinned tracks never do.
- **B7** When compiled, then `template` lists the banner and nav rows, then one row of area
  names per row track with its size, then ` / ` and the column sizes.
- **B8** When the view is expanded, then it takes the largest rectangle of whole panes that
  holds `right`, leaves `player` and `hud` out and cuts no other pane; its `covers` are those
  panes. In Spotify's own layout that is `lib main right`. Without `right`: `null`.
- **B9** When staged, then the HUD is docked as a strip on top of the player and nothing else
  moves relative to each other (Spotify's own layout stays as it is); without the HUD or
  without the player, the tree is returned unchanged.
- **B10** Two trees are the same when they compile to the same grid with every pane lying
  the same way, however they are nested; a pane moved, or turned from a row to a column,
  makes them differ.
- **B11** Every preset is a valid tree with a name of its own, the first is the default,
  and no two are the same.

## Rules here
- Pure: no DOM, clock or storage (`tools/check/no_world.py`).
- Box coordinates are halvings of 0..1 (exact in binary), so they are compared with `===`.

## Done when
- `node --test "tests/core/layout/*.test.ts"` and `make check` pass.
