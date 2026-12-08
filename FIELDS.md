# FIELDS: the state of `tui-hud.ts` (FLOW-1, FLOW-9)

Every piece of state that lives in the `tuiHud` closure, who writes it and who reads it,
before any `sys/` folder is cut out (SHAPE-4). Line numbers are those of `tui-hud.ts` at
603738a (the commit that added this file); they go stale as the file is cut, and the
rows of the folders cut out since are under "Moved out".

## Sections (writers and readers are named by these)
The `// ---------- name ----------` headers, plus the two stretches that have none:

| Short | Header | Lines |
|---|---|---|
| start | (none: imports, `ID`, `on` / `off`) | 1–27 |
| breaker | circuit breaker | 28–51 |
| dither | dither | 52–66 |
| icons | icons | 67–145 |
| dissolve | dissolve (the keyframes) | 146–169 |
| look | look (the main stylesheet text) | 170–582 |
| palette | ANSI palette from huewire | 583–597 |
| gradients | gradients → dither | 598–690 |
| entity | entity pages (and the structure tags + the scan, 757–791) | 691–791 |
| dis-run | dissolve runtime | 792–805 |
| hover | hover → dissolve | 806–997 |
| hud | the HUD pane | 998–1058 |
| toggle | toggle | 1059–1069 |
| frames | pane frames (and the top bar and page tint, 1157–1236) | 1070–1236 |
| dock | keep it docked | 1237–1239 |
| layout | layout (hosts, grid, handles, shelf, library bar, meters, cover, drop, keys, first run 1759–1764, bar sync) | 1240–1776 |
| tail | (none: the intervals, the history listener, `dispose`) | 1777–1821 |

"Writes" means assigns the name, changes the collection (`set`, `add`, `delete`,
`clear`, `push`), or assigns into an entry or a key. The initial value counts, in the
section where it is declared. Found by scanning code only (comments and string text
blanked, so CSS selectors such as `button[...]` don't count), then checked by hand.

## Moved out
- **sys/breaker** (D1): `off`, `dead`, `disposed`, `hits`, `timers`, `frames_` now live
  inside the breaker value `brk` (breaker section), which every section uses through
  its functions (`guard`, `later`, `cancel`, `nextFrame`, `every`, `on`, `runaway`,
  `isDead`) and none writes. Its `dispose` clears its intervals, timers, frames and
  listeners; the tail's `dispose` calls it first. `disposeFn` stays in the wiring
  (breaker section; set in the tail, called by the breaker on a trip and by
  `window.__tuiHud.dispose`). The `tick` and `theme` intervals go through `every`.
- **sys/palette** (D2): `themeText` now lives inside the poller value `palette`
  (palette section). The first run calls `palette.start()` (one poll, then every 3 s
  through the breaker); the tail's `dispose` calls `palette.dispose()`, which takes the
  six `--tui-<accent>` properties off (the tail's own list no longer names them).
- **sys/dissolve** (E1): `live` now lives inside the value `dissolver` (dis-run
  section); `dissolve` is its `play`, used by hud, frames and layout as before. The
  tail's `dispose` calls `dissolver.dispose()`. `reduced` (the reduced-motion query)
  stays in the wiring for it (sys/hover's browser world asks the same query itself).
- **sys/hud** (E2, the hud + toggle + dock sections): `pane`, `frame`, `shown`,
  `offline`, `probing`, `aliveAt`, `button` (and `msg`) now live inside the value
  `hud`, one writer, so `button` is no longer written by two sections. Others reach it
  only through its functions: frames, dock and layout read `pane` (= `hud.el`), layout's
  `hudUp` is `hud.is_up`, the resize drag calls `hud.block_pointer` (it used to set the
  iframe's `pointer-events` itself), the first run calls `hud.start()`, the tick
  `hud.tick()`, the tail's `dispose` `hud.dispose()`, and `window.__tuiHud.show` is
  `hud.show`. `dock` stays in the wiring for its grid tag (the structure tags are not
  the HUD's job) and calls `hud.dock()`. `HUD_URL` is checked where it is read.

- **sys/hover** (E3): `cands`, `kills`, `sheetsDone`, `probeDirty`, `probeAt`, `disKey`,
  `hostSel`, `sheetsTimer`, `probeTimer`, `chain`, `leaving`, and the owned `dis` sheet
  and `headMo` now live inside the value `hover`. The scan calls `hover.probe_soon()`,
  the history listener `hover.navigated()` (it used to write `cands` and `probeDirty`),
  the tail's `dispose` `hover.dispose()`. `stats.hoverRules` / `stats.kills` are still
  the wiring's, written by the callback it gives `hover_browser_world`.
- **core/sheet** (G, the icons + dissolve keyframes + look sections): the stylesheet
  text is `sheet_css(inputs)`, no state. The wiring measures each glyph once
  (`glyphShift` over `sheet_glyphs()`, so `shiftCache` is gone), reads the three saved
  sizes, and still makes and removes the `style` element.
- **sys/meters** (I): `vmeters`, `vmHost`, `dragFrac` now live inside the value
  `meters`. It is given [5]'s element by the wiring (`hostOf("player")`) and reads its
  `data-tui-orient`; layout calls `meters.place()`, the tick `meters.sync_bar()`, the
  tail's `dispose` `meters.dispose()` (which now takes `--tui-cover` off, not the
  `oriented` loop). `setText` stays in the wiring for the library bar.
- **sys/shelf** (H, the shelf and library bar of the layout section): `shelfEl`,
  `shelfOrig`, and the owned `libBar` now live inside the value `shelf`. `placeHandles`
  calls `shelf.sync()` (was `shelfSync`), the tail's `dispose` `shelf.dispose()`. It is
  given `hostOf("lib")` and `handlesSoon` as functions; it reads `data-tui-orient` and
  `data-tui-mini`, which layout still writes. `setText` stays for the meters.

- **sys/paint** (F, the gradients + entity sections): `seen`, `touched`, `info`,
  `curBg`, `redo`, `redoRaf`, `ramps`, `rampSet` and `styleMo` now live inside the value
  `paint`, one writer. The scan calls `paint.classify`, the scan, tick and history
  listener `paint.ramp` (alias `entityRamp`), the page tint `paint.fill_of` (it used to
  read `curBg`), the history listener `paint.navigated()` (it used to replace `seen`),
  the tail's `dispose` `paint.dispose()`. `stats.fast` / `full` / `ramp` are still the
  wiring's, counted by the callback it gives `paint_browser_world`; `topBar` is the
  other callback (after a redo).
- **sys/scan** (L, the structure tags and the scan queue): `tagged`, `pending`,
  `scanTimer`, `rootEl` and `mo` now live inside the value `scan`, so `tagged` has one
  writer. `dock` calls `scan.tag_grid()`, the first run and the tick
  `scan.tag_structure()`, the history listener `scan.queue_root()` (600 ms after a
  navigation), the tail's `dispose` `scan.dispose()`. It is given `grid`, `paint`
  (`classify`, `ramp`) and `hover.probe_soon`.

## Shared state

| Field | Type | Unit | Writer(s) | Readers | Meaning |
|---|---|---|---|---|---|
| `dithers` | `Map<"fill\|kind", css>` | – | dither 58, 62 | dither 63 | memo of `dither_css` |
| `shiftCache` | `Map` | px | icons 112, 131 | icons 115 | memo of each glyph's centring shift |
| `seen` | `WeakSet<Element>` | – | gradients 599, 665; entity 709, 756; tail 1781 (new set on navigation) | gradients 664 | elements already classified |
| `touched` | `Set<Element>` | – | gradients 605, 629, 640, 655 | gradients 608, 667; tail 1806 | elements carrying our dither properties (and watched by `styleMo`) |
| `info` | `WeakMap<Element, {c0, c1, inline, kind, dot, bg}>` | – | gradients 622, 631, 656, 685; entity 709 | gradients 615; entity 708 | a gradient's two ends and what was last written, for the fast recolour |
| `curBg` | `WeakMap<Element, css>` | – | gradients 623, 631, 638; entity 746 | frames 1176 | the fill we last put on an element (what its computed colour now reads) |
| `redo` | `Set<Element>` | – | gradients 608, 612, 624 | gradients 611 | elements whose inline style Spotify rewrote, to redo next frame |
| `redoRaf` | rAF id | – | gradients 611, 612, 625 | – | the pending redo frame (0: none) |
| `ramps` | `WeakMap<Element, {top, bot}>` | `t_rgba` | entity 697, 710, 755 | gradients 646, 663 | pieces of the entity ramp, whose colours entity owns |
| `rampSet` | `Set<Element>` | – | entity 698, 710, 755 | entity 747, 750 | the same pieces, iterable |
| `npvWas`, `npvCovered` | `boolean`, `t_leaf[]` | – | frames 1123 (declared); layout 1324, 1330 | frames 1130; layout 1323, 1326 | the expanded view was up at the last layout, and the panes it covered |
| `frames` | `Map<pane def, {host, frame, t, f, tv, fv}>` | – | frames 1128, 1135, 1147 | frames 1134, 1138; tail 1805 | each pane's frame element and its last texts |
| `footRaf` | rAF id | – | frames 1157–1158 | – | pending footer update |
| `barKey`, `barEl`, `barContent`, `barShowing` | `string`, `Element`, `Element`, `boolean \| null` | – | frames 1164, 1219, 1226, 1232 | frames 1215, 1224, 1228; tail 1799–1801 | the top bar we follow, and what we last made of it |
| `barRaf` | rAF id | – | frames 1167–1168 | – | pending top-bar update |
| `tintEl`, `tintMissAt` | `Element \| null`, `number` | `tintMissAt`: ms | frames 1175, 1182–1191; tail 1781 (reset on navigation) | frames 1183–1191 | the element whose fill tints the page, and when a search last found none |
| `layout` | `t_tree` (persisted: `tui-hud:layout`) | – | layout 1253, 1257 | layout 1254, 1305, 1720, 1755–1757 | the split tree of the panes |
| `hostCache` | `Map<t_leaf, Element>` | – | layout 1263, 1267, 1271 | layout 1265, 1279 | the grid child that carries each pane |
| `overlays` | `Set<Element>` | – | layout 1276, 1286 | tail 1811 | elements tagged `data-tui-overlay` |
| `layKey` | `string` | – | layout 1292, 1360 | layout 1358 | key of the last grid written |
| `lastGrid` | `{box, colT, rowT, cellAt}` | – | layout 1292, 1314 | layout 1386–1575 | the last compiled grid (for handles, resizing, drop) |
| `layRaf`, `handleRaf` | rAF id | – | layout 1292–1293, 1381–1382 | – | pending layout / handle placement |
| `oriented` | `Set<Element>` | – | layout 1298, 1353, 1367 | tail 1813 | panes given `data-tui-orient` |
| `sizes` | `{w: {key: px}, h: {key: px}}` (persisted: `tui-hud:sizes`) | px | layout 1299, 1537–1538, 1576 | layout 1300, 1308, 1536 | pinned track sizes the user dragged |
| `handleKey` | `string` | – | layout 1381, 1458, 1490, 1497 | layout 1489 | key of the handles last placed |
| `shelfEl` | `Element \| null` | – | layout 1405, 1418 | layout 1454 | the library shelf's list, when scaled |
| `vmHost`, `dragFrac` | `Element \| null`, `number \| null` | `dragFrac`: 0..1 | layout 1591, 1594, 1630, 1641 | layout 1600–1605 | where the meters sit; the seek / volume fraction while dragging |
| `active` | `t_leaf` | – | layout 1657, 1659, 1660 | layout 1755–1757 | the pane the keys act on |
| `stats` | `{fast, full, bar, tintScans, ramp, hoverRules, kills}` | counts | gradients 606, 616; entity 714; hover 957; frames 1185, 1206 | tail 1820 (`window.__tuiHud.stats`) | handler counters, for debugging |

Owned nodes and observers that one section makes and others use (created once; only
`dispose` undoes them):

| Name | Made in | Also used in |
|---|---|---|
| `style` | look 578 | tail 1810 |
| `barMo` | frames 1169 | tail 1791 |
| `layStyle`, `cinemaMo`, `handleBox`, `libBar`, `handleRo`, `dropEl` | layout | tail 1810, 1814 |
| `layStyle`, `cinemaMo`, `handleBox`, `handleRo`, `vmeters`, `dropEl` | layout | tail 1810, 1814 |

TWO WRITERS: `tintEl`, `tintMissAt`: frames, tail (history listener)
TWO WRITERS: `npvWas`, `npvCovered`: frames (declaration only), layout
TWO WRITERS: `stats`: gradients, entity, hover, frames (each its own keys)

## Proposed `sys/` folders, and the order to cut them
A proposal for the overseer and the owner; nothing here is changed yet. Each folder
brings its own `dispose` (what the tail does for it today), so the teardown writes in
the last TWO WRITERS line move with their folders. Each navigation reset the history
listener does by hand becomes a `<folder>_navigated()` the wiring calls (FLOW-2: a
request, not a write into someone else's state).

1. **`sys/breaker`**: the circuit breaker: `guard`, `later`, `nextFrame`, `cancel`,
   `runaway`, `on`, and the undo list. Fields `dead`, `disposed`, `hits`, `timers`,
   `frames_`, `off`; everyone uses it, so it goes first. `disposeFn` stays in the
   wiring.
2. **`sys/palette`**: polls huewire's theme from the HUD server and sets the six
   `--tui-<accent>` properties. Field `themeText`. One section, no shared state.
3. **`sys/dissolve`**: plays and ends the dissolve animations on elements. Field `live`.
4. **`sys/hud`** (the HUD pane + toggle + keep docked): the audio-hud pane, its iframe
   and its player-bar button. Fields `pane`, `frame`, `shown`, `offline`, `probing`,
   `aliveAt`, `button` (toggle and hud become one writer). It publishes
   `hud_pointer_block(on)` for the resize drag, and is given `on_change` (today
   `applyLayout`) by the wiring.
5. **`sys/hover`**: hover and leave on Spotify's own controls go through the dissolve.
   Fields `cands`, `kills`, `sheetsDone`, `probeDirty`, `probeAt`, `disKey`, `hostSel`,
   `chain`, `leaving`, the timers, `dis`, `headMo`; the tail's writes become
   `hover_navigated()`.
6. **`sys/paint`** (gradients + entity ramp, one folder): Spotify's gradients and the
   entity page's header ramp drawn as dither. Merging the two sections is what makes
   `seen`, `info` and `curBg` single-writer; the tail's `seen` reset becomes
   `paint_navigated()`, and frames reads `curBg` through `paint_fill_of(el)`. Fields
   `seen`, `touched`, `info`, `curBg`, `redo`, `redoRaf`, `ramps`, `rampSet`,
   `styleMo`.
7. **`sys/scan`**: tags Spotify's structure (`data-tui-grid` …) and queues new nodes
   for painting. Fields `tagged`, `pending`, `scanTimer`, `rootEl`, `mo`; it calls
   paint's `paint_classify` (today `classify`) and hover's `hover_probe_soon`.
8. **`sys/frames`** (pane frames + top bar + page tint): the `[n]` title and status
   borders, the top bar's dither band and the page tint. Fields `frames`, `footRaf`,
   `bar*`, `tintEl`, `tintMissAt`, `barMo`; first move the `npvWas` / `npvCovered`
   declaration to layout (no output change), and the tail's tint reset becomes
   `frames_navigated()`.
9. **`sys/shelf`** (shelf + library bar): the library as a scaled shelf, its covers at
   640 px, and its filter and sort bar. Fields `shelfEl`, `libBar`.
10. **`sys/meters`** (the volume and seek meters, the cover column, the bar's play and
    volume tags): Fields `vmHost`, `dragFrac`, `vmeters`.
11. **`sys/layout`** last, the most tangled: the panes' grid, hosts, overlays, handles,
    resizing, drag-to-dock and the move keys. Fields `layout`, `hostCache`, `overlays`,
    `layKey`, `lastGrid`, `layRaf`, `oriented`, `sizes`, `handleKey`, `handleRaf`,
    `active`, `npvWas`, `npvCovered`, `layStyle`, `cinemaMo`, `handleBox`, `handleRo`,
    `dropEl`.

`stats` is split: each folder keeps its own counters, and the wiring puts them together
as `window.__tuiHud.stats`. What then stays in `tui-hud.ts` is the wiring: the
intervals, the history listener calling each `*_navigated()`, the first run, and the
`dispose` that calls each folder's. The stylesheet text (dissolve, look, icons) is
pure and is `core/sheet` (task G).
