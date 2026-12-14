# FIELDS: the wiring map

`tui-hud.ts` holds no state of its own but `dispose_all` and `stats`; every other field
belongs to one folder and is listed under "Owns" in that folder's `CONTRACT.md`. This is
how the folders are joined.

## Folders
Every `<folder>_make` also takes the breaker (except the breaker's own). "Given" names
other folders' functions and values; "the page" means only its own browser world.

| `sys/` folder | Given | Publishes |
|---|---|---|
| `breaker` | what a runaway calls: `dispose_all` | `runaway`, `guard`, `later`, `cancel`, `next_frame`, `every`, `on`, `is_dead`, `is_disposed`, `dispose` |
| `sheet` | owner id, dot size, dissolve length | `dispose` |
| `palette` | the HUD server's `/theme` URL; `on_base` (the page was recoloured: `paint.navigated`, `scan.queue_root`, `paint.ramp`, `frames.top_bar`) | `poll`, `start`, `dispose` |
| `paint` | dot size, `stats` counter, `frames.top_bar` | `classify`, `ramp`, `fill_of`, `navigated`, `dispose` |
| `scan` | `grid`, `paint` (`classify`, `ramp`), `hover.probe_soon` | `tag_structure`, `tag_grid`, `queue_root`, `dispose` |
| `dissolve` | dissolve length | `play`, `end`, `dispose` |
| `hover` | `stats` counter, dissolve length | `probe_soon`, `navigated`, `dispose` |
| `switch` | `layout` (`tree`, `set_tree`: reads and requests) | `hud_key`, `strip_key`, `sync`, `dock`, `dispose` |
| `hud` | `grid`, `layout.apply`, `switch.hud_key` (its button), the dissolver | `el`, `is_shown`, `is_up`, `show`, `start`, `tick`, `block_pointer`, `dock`, `dispose` |
| `frames` | the extension's id, `grid`, `hud.el`, `layout` (`npv_takeover`, `check_npv`, `mark_taken`), `paint.fill_of`, `stats` counter, the dissolver | `frame_all`, `foot_soon`, `top_bar`, `navigated`, `dispose` |
| `lyrics` | nothing | `follow`, `dispose` |
| `layout` | `grid`, `hud` (`el`, `is_up`), `frames.foot_soon`, `lyrics.follow`, `meters.place`, `arrange` (`soon`, `watch`), `switch.sync`, the dissolver | `apply`, `soon`, `set_tree`, `tree`, `sizes`, `last_grid`, `pin_size`, `save_sizes`, `drop_size`, `host_of`, `npv_takeover`, `check_npv`, `dispose` |
| `shelf` | `layout.host_of("lib")`, `arrange.soon` | `sync`, `missed`, `dispose` |
| `strip` | the extension's id, `layout.host_of("lib")`, `switch.strip_key` (its button), `arrange.soon` | `sync`, `is_up`, `failed`, `dispose` |
| `arrange` | `grid`, `hud` (`is_up`, `block_pointer`), `strip.sync` then `shelf.sync` (before each placing), `layout` (reads and requests), the dissolver | `soon`, `watch`, `dispose` |
| `meters` | `layout.host_of("player")`, the now-playing bar's selector | `place`, `sync_bar`, `dispose` |
| `quiet` | nothing | `dispose` |

## Fields two parts read (FLOW-9)
| Field | Writer | Readers | Meaning |
|---|---|---|---|
| `stats` (`t_tui_stats`, `shared/window.d.ts`) | the wiring, from `paint`, `frames`, `hover` callbacks | `window.__tuiHud.stats` | handler counters, for debugging |
| `data-tui-grid` | `scan` | `layout`, the stylesheet | Spotify's root grid |
| `data-tui-area` | `scan` | `layout`, the stylesheet | a grid child's own area (none on what layout places) |
| `data-tui-overlay` | `layout` | `scan`, the stylesheet | which cell an overlay of Spotify's takes |
| `data-tui-orient`, `data-tui-mini` | `layout` | `meters`, `shelf`, the stylesheet | a pane lies in a row or column; the library is covers only |
| `data-tui-strip` | `strip` | `shelf`, the stylesheet | on the library's pane while we draw its row ourselves: Spotify's list is not rendered, and there is no shelf |
| `data-tui-stood`, `data-tui-wake` | `shelf` | the stylesheet (`data-tui-wake`) | the box of Spotify's rows on a shelf reports an upright top (decisions/004); its two ends are out for a frame |
| `--tui-page-dark` (`#tui-hud-tint`) | `frames` | the stylesheet (`core/sheet`'s `SHEET_TINTED` names who draws it) | the page's tint under the bar's shade, set on the elements that draw it, not on the page |
| `data-tui-taken` | `layout` (`mark_taken`, called by itself and after each frame pass of `frames`) | `layout`'s sheet | on the grid while a takeover (an overlay child) has a pane's frame; stands in for a `:has()` (decisions/005) |
| `data-tui-pane` | `frames` | `layout`, `arrange`, the stylesheet | the pane's `[n]` |
| `data-tui-glide` (on `<html>`) | `layout` | the stylesheet | the panes are gliding to a new arrangement: they are named for the View Transition, and Spotify's own slides are not switched off |
| `.tui-switch`, `data-tui-key` | `switch` | the stylesheet | the switch row in the top bar and each of its keys, by label |
| `.tui-strip` | `strip` | `scan` (never painted), the stylesheet | our own row of the library's cards |

## Startup order (once Spotify is there; a previous instance is disposed first)
1. `breaker`: everything else takes it.
2. `sheet`: the main stylesheet goes into the head before layout's and hover's sheets.
3. `palette`, `paint`, `scan`, `dissolve`, `hover`.
4. `switch`, then `hud`: it takes its key from the row, and makes the pane that
   frames and layout are given.
5. `frames`, `lyrics`, then the pane and the row are docked and the grid tagged.
6. `layout`, `shelf`, `strip`, `arrange`: arrange is handed `layout`, and `strip.sync` and
   `shelf.sync` as what runs before each placing (the strip first: where it is up, there is
   no shelf).
7. `meters`, `quiet`.
8. First run: `scan.tag_structure` (layout does nothing until the grid is tagged),
   `layout.apply`, `frames.frame_all`, `hud.start`, `palette.start`.
9. Then the 1 s tick and the history listener (400 / 600 / 700 ms after a navigation,
   while Spotify renders the new page).

A function of a folder made later (`layout.apply` given to `hud`, and so on) is only
called from step 8 on, or asynchronously.

## Dispose order
`breaker` first, so that no timer, frame or listener runs while the rest is taken apart.
Then `palette`, the history listener, `meters`, `quiet`, `dissolve`, `hover`, `hud`, `switch`
(after `hud`, which takes its key off the row), `frames`,
`lyrics`, `paint`, `scan`, `sheet`, `arrange`, `strip`, `shelf`, `layout`. `arrange`, `strip` and
`shelf` go before `layout`, whose panes they work on. The rest is the order the single file had; no other
dependency is known.
