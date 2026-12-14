# tui-hud

A Spicetify extension that draws Spotify like a TUI (box-drawing panes, dither, Nerd Font icons),
with movable, resizable panes and audio-hud docked as pane `[4]`. What it does: [README.md](README.md).

## Code design
Follow my Code Book: ~/_research/software/me/code-book.md
(read it first, then the chapters it names). Kind: web (TypeScript in the browser, no server).
Check command: `make check`. One folder's tests: `node --test "tests/<path>/*.test.ts"`.
Differences from the book:
- The browser bundle is one file Spotify loads: `build/tui-hud.js`, made by esbuild from
  `tui-hud.ts` (decisions/001).

## Run and check
- `node dev.mjs`: build, then hot-load into the running Spotify (DevTools port 9223)
- `make check`: typecheck, build, tests, shape checks (`tools/check/`)
- `make pin > a.txt` before and after a change that should not change output, then
  `diff`: every stylesheet, `data-tui-*` attribute and `--tui-*` variable it sets, on
  `<html>` and inline on any element, and the shelf pictures' `srcset` / `sizes` (PROOF-3)
- `make install`: check, then copy the bundle into Spotify (`spicetify refresh -e -n`, no
  restart). Spotify starts from that copy, not from `build/`: skip this and the next
  restart runs an old version
- `./install.sh`: build, link `build/tui-hud.js` into Spicetify, run the HUD server with Spotify

## Layout (one job per folder; each has a CONTRACT.md and an index.ts)
- `tui-hud.ts`: the wiring file
- `FIELDS.md`: the wiring map: what each `sys/` folder is given and publishes, shared fields,
  startup and dispose order
- `core/layout/`: the split tree of the five panes compiled to one CSS grid, and where
  Spotify's expanded now-playing view goes
- `core/dither/`: 8×8 Bayer ordered dither as CSS image text (the dot size is an input)
- `core/colour/`: CSS colours read, mixed and written; a gradient as a two-colour dither choice
- `core/palette/`: huewire's theme text → the six ANSI accent colours
- `core/images/`: a Spotify thumbnail URL → the same picture at 640 px
- `core/library/`: Spotify's library items → the cards a strip of them shows (kind, order, filter)
- `core/sheet/`: the one stylesheet as text, and the icon table (CSS past 80 columns: decisions/002)
- `sys/sheet/`: puts the stylesheet on the page: measures the glyphs, reads the saved sizes
- `sys/breaker/`: the circuit breaker every observer, timer, frame and listener runs through
- `sys/palette/`: polls huewire's theme from the HUD server and sets the six accents
- `sys/dissolve/`: plays the dither dissolve on an element and always takes it off again
- `sys/paint/`: Spotify's gradients as dithers of their own colours; an entity page's as one ramp
- `sys/frames/`: the panes' `[n]` title and status borders, the top bar's band and the page tint
- `sys/hover/`: Spotify's hover reveals dissolve, from the rules in its own stylesheets
- `sys/hud/`: audio-hud docked as pane [4]: its pane, iframe, its key and Ctrl+Alt+H
- `sys/switch/`: the keys in the top bar: the HUD on or off, the library strip, and the preset arrangements
- `sys/meters/`: the seek and volume meters and big cover of a standing player pane, and the
  bar's play and volume tags
- `sys/layout/`: the saved split tree applied to Spotify's root grid, and the expanded view's cell
- `sys/lyrics/`: the expanded view's lyrics kept on the line being sung, in any size of the view
- `sys/arrange/`: the resize handles, title drag-to-dock and move keys, as requests to layout
- `sys/shelf/`: the library in a row as a scaled shelf: 640 px covers, filter and sort bar
- `sys/strip/`: the library in a row drawn by us from Spotify's library data, when its key is on
  (a trial: decisions/006)
- `sys/quiet/`: the pointer over Home's shortcut tiles kept from Spotify's hover handlers,
  which redraw all of Home at each tile (decisions/007)
- `sys/scan/`: tags Spotify's structure, and hands the nodes it adds to the painter in batches
- `shared/spicetify.d.ts`: the `Spicetify` global, typed only as far as it is used
- `shared/window.d.ts`: `window.__tuiHud` and its counters
- `tests/`: mirrors `core/` and `sys/` (`tests/sys/fake_world.ts`: the fake breaker world they share)
- `tools/pin.mjs`: what the loaded extension sets in Spotify, as text (PROOF-3)
- `tools/check/`: `contract_doc`, `no_cross`, `no_world`, `style`, run by `make check`

## Rules here
- `sys/` folders keep no module state (CODE-5): each publishes
  `<folder>_make(breaker, world, ...) -> { ..., dispose }`, made once in `tui-hud.ts`,
  its `dispose` called from the wiring's. What the outside world gives (clock, timers,
  fetch, the page) is passed in as `t_<folder>_world`, so tests run on fakes (PROOF-9).
- `Spicetify` is declared once, with only what `sys/` uses, in `shared/spicetify.d.ts`;
  add to it when a folder needs more, never `any`.
- Spotify's DOM is React's: restyle and tag, never move or rebuild its nodes. What we draw
  ourselves (the HUD's pane, the library strip) stands beside them (decisions/006). An
  event may be kept from Spotify only where a decision says so (decisions/007).
- Selectors: `data-testid`, aria labels, ids, grid area names. Never hashed class names.
- Every observer, timer, frame, interval and listener goes through the circuit breaker
  (`guard`, `later`, `nextFrame`, `every`, `on`); `dispose` undoes everything it set.
