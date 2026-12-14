# CONTRACT: sys/frames/

## Job
Draw the borders' text and the page's colour around Spotify: each pane's frame
(`[n]` title, status), the top bar's dither band and the page tint.

## Owns
Per value (no module state): each pane's frame and last texts, the pending
footer and top-bar frames, the top bar followed and what was last made of it,
the element whose fill tints the page and when a search last found none.
On the page: `.tui-frame`, `data-tui-pane`, `data-tui-photo`, `--tui-bar-c`,
`.tui-solid`, `.tui-leaving`, and `--tui-page-dark` in a stylesheet of its own
(`#<id>-tint`: one rule on core/sheet's `SHEET_TINTED`, never on the main view, where
the whole page would inherit it and be restyled at each change).

## Publishes (only through `index.ts`)
- `t_frames_host`: an element a frame goes in (one value per element);
  `t_frames_pane`: a pane's number and texts.
- `t_frames_tinted`: an element whose fill may tint the page; `t_frames_bar` /
  `t_frames_title`: the top bar and its title.
- `t_frames_world`: the page as the above, with a frame on the page, the main
  view and the watcher of the bar's attributes; `check_layout()` (before each
  frame pass), `framed()` (after each), `count(key)` (`"bar"`, `"tintScans"`: the wiring's counters).
- `frames_make(breaker, world, dissolver) -> { frame_all, foot_soon, top_bar,
  navigated, dispose }`.
  - `frame_all()`: make, refill or drop every frame (each tick, navigation);
    `foot_soon()`: `frame_all` and `top_bar` next frame; `top_bar()`: the
    tint and the band; `navigated()`: look for the tint afresh (FLOW-2).
- `frames_browser_world(inputs) -> t_frames_world`; `inputs` is what the wiring
  gives it.

## Uses
- `core/colour`, `core/sheet` (`SHEET_TINTED`), `sys/breaker` (`guard`, `next_frame`,
  `on`, `runaway`), `sys/dissolve` (`play`), through their `index.ts`.

## Behaviours (one test each)
- **B1** A frame's title and status are written only when they changed; each pass
  calls `check_layout` first and `framed` last.
- **B2** Any number of scrolls make one footer update on the next frame.
- **B3** A frame is made in its pane's element, remade when that element or the
  frame is gone; an optional pane (a takeover) loses frame and number when it
  goes, others keep theirs.
- **B4** A pane whose text throws gets an empty text; the others are filled.
- **B5** The tint is the entity header's fill, else the remembered element's,
  else that of the first searched element opaque enough (> 0.9), else the
  bar's `--background-base`.
- **B6** A search that found none waits 2 s before the next, until `navigated`.
- **B7** The band's colour is the page's under a 0.6 black shade, the page's
  variables follow it, and the bar is solid when Spotify shows its title (or,
  with none, at opacity 0.5 or more).
- **B8** A new bar just is; a change on the same bar dissolves band and title.
- **B9** A bar changing more than 40 times a second is left alone (runaway).
- **B10** `dispose` removes every frame, `data-tui-*`, the tint (its stylesheet), the
  bar's classes and colour, and stops watching.

## Rules here
- The page and Spicetify are reached only through the world.

## Done when
- `node --test "tests/sys/frames/*.test.ts"` and `make check` pass.
