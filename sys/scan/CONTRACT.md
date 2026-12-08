# CONTRACT: sys/scan/

## Job
Look at what Spotify puts on the page: tag its structure for the stylesheet, and hand
the new nodes to the painter, a batch at a time.

## Owns
Per value (no module state): the elements it tagged, the roots queued for the next scan
and its timer, the observer of the page's root. On the page: `data-tui-area`,
`data-tui-grid`, `data-tui-thead`, `data-tui-sub`.

## Publishes (only through `index.ts`)
- `t_scan_el`: what it reads and writes on an element.
- `t_scan_world`: `root` (what is watched), `grid()` (Spotify's root grid), `grid_area(el)`
  (computed), `all(selector)` (on the page), `watch(fn, options) -> stop` (a
  `MutationObserver` on `root`), `classify(el)`, `ramp()` (the painter's), `scanned()`
  (a batch was scanned).
- `t_scan`: `{ tag_structure, tag_grid, queue_root, dispose }`.
- `scan_make(breaker, world, owner_id) -> t_scan`: starts watching and queues `root`.
  `owner_id` is the id of our own pane, never painted.
- `scan_browser_world(grid, paint, scanned) -> t_scan_world`: the real one.
- `SCAN_DELAY_MS`: 250.

## Uses
- `sys/breaker` (`guard`, `later`), `sys/paint` (the type of an element to classify),
  through their `index.ts`. From the wiring: the grid, the painter, what follows a scan.

## Behaviours (one test each)
- **B1** A burst of added nodes is one scan, 250 ms after the first; a node queued twice
  is scanned once, and a node added after a scan starts the next.
- **B2** A node that left the page before its scan is skipped, as are nodes in a track
  row or in our own pane, and rows under a scanned node.
- **B3** Only added elements are news: the watch asks for `childList` and `subtree`
  alone (our attribute writes never come back), and text nodes queue nothing.
- **B4** A scan tags, then classifies each root and its `div, section, header, a`, then
  calls `ramp`, then `scanned`.
- **B5** `tag_structure`: each grid child gets its own grid area once; the grid under
  `.Root`, a header row's table and an entity header's lines without the title are
  tagged; a line that gets the title loses `data-tui-sub`.
- **B9** A grid child that layout places (it carries `data-tui-overlay`) has no
  `data-tui-area`, whether the scan or the layout came first: its computed area is then
  ours, not Spotify's.
- **B6** `tag_grid` tags only the grid, and only under `.Root`.
- **B7** `queue_root` scans the whole root again (after a navigation).
- **B8** `dispose` takes the four attributes off every element it tagged and stops
  watching.

## Rules here
- Spotify's nodes are tagged, never moved.

## Done when
- `node --test "tests/sys/scan/*.test.ts"` and `make check` pass.
