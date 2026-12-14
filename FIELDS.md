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
| `palette` | the HUD server's `/theme` URL | `poll`, `start`, `dispose` |
| `paint` | dot size, `stats` counter, `frames.top_bar` | `classify`, `ramp`, `fill_of`, `navigated`, `dispose` |
| `scan` | `grid`, `paint` (`classify`, `ramp`), `hover.probe_soon` | `tag_structure`, `tag_grid`, `queue_root`, `dispose` |
| `dissolve` | dissolve length | `play`, `end`, `dispose` |
| `hover` | `stats` counter, dissolve length | `probe_soon`, `navigated`, `dispose` |
| `hud` | `grid`, `layout.apply`, the dissolver | `el`, `is_shown`, `is_up`, `show`, `start`, `tick`, `block_pointer`, `dock`, `dispose` |
| `frames` | `grid`, `hud.el`, `layout` (`npv_takeover`, `check_npv`), `paint.fill_of`, `stats` counter, the dissolver | `frame_all`, `foot_soon`, `top_bar`, `navigated`, `dispose` |
| `lyrics` | nothing | `follow`, `dispose` |
| `layout` | `grid`, `hud` (`el`, `is_up`), `frames.foot_soon`, `lyrics.follow`, `meters.place`, `arrange` (`soon`, `watch`), the dissolver | `apply`, `soon`, `set_tree`, `tree`, `sizes`, `last_grid`, `pin_size`, `save_sizes`, `drop_size`, `host_of`, `npv_takeover`, `check_npv`, `dispose` |
| `shelf` | `layout.host_of("lib")`, `arrange.soon` | `sync`, `missed`, `dispose` |
| `arrange` | `grid`, `hud` (`is_up`, `block_pointer`), `shelf.sync`, `layout` (reads and requests), the dissolver | `soon`, `watch`, `dispose` |
| `meters` | `layout.host_of("player")`, the now-playing bar's selector | `place`, `sync_bar`, `dispose` |

## Fields two parts read (FLOW-9)
| Field | Writer | Readers | Meaning |
|---|---|---|---|
| `stats` (`t_tui_stats`, `shared/window.d.ts`) | the wiring, from `paint`, `frames`, `hover` callbacks | `window.__tuiHud.stats` | handler counters, for debugging |
| `data-tui-grid` | `scan` | `layout`, the stylesheet | Spotify's root grid |
| `data-tui-area` | `scan` | `layout`, the stylesheet | a grid child's own area (none on what layout places) |
| `data-tui-overlay` | `layout` | `scan`, the stylesheet | which cell an overlay of Spotify's takes |
| `data-tui-orient`, `data-tui-mini` | `layout` | `meters`, `shelf`, the stylesheet | a pane lies in a row or column; the library is covers only |
| `data-tui-pane` | `frames` | `layout`, `arrange`, the stylesheet | the pane's `[n]` |

## Startup order (once Spotify is there; a previous instance is disposed first)
1. `breaker`: everything else takes it.
2. `sheet`: the main stylesheet goes into the head before layout's and hover's sheets.
3. `palette`, `paint`, `scan`, `dissolve`, `hover`.
4. `hud`: it makes the pane that frames and layout are given.
5. `frames`, `lyrics`, then the pane is docked and the grid tagged.
6. `layout`, `shelf`, `arrange`: arrange is handed `layout` and `shelf.sync` as values.
7. `meters`.
8. First run: `scan.tag_structure` (layout does nothing until the grid is tagged),
   `layout.apply`, `frames.frame_all`, `hud.start`, `palette.start`.
9. Then the 1 s tick and the history listener (400 / 600 / 700 ms after a navigation,
   while Spotify renders the new page).

A function of a folder made later (`layout.apply` given to `hud`, and so on) is only
called from step 8 on, or asynchronously.

## Dispose order
`breaker` first, so that no timer, frame or listener runs while the rest is taken apart.
Then `palette`, the history listener, `meters`, `dissolve`, `hover`, `hud`, `frames`,
`lyrics`, `paint`, `scan`, `sheet`, `arrange`, `shelf`, `layout`. `arrange` and `shelf` go before
`layout`, whose panes they work on. The rest is the order the single file had; no other
dependency is known.
