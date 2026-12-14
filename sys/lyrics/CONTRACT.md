# CONTRACT: sys/lyrics/

## Job
Keep the lyrics of Spotify's expanded now-playing view on the line being sung, whatever
size the view has.

## Owns
Per value (no module state): the view whose size is watched, and the undo of that watch.

## Publishes (only through `index.ts`)
- `t_lyrics_el`: the view's element; nothing on it is read, it is handed to the world.
- `t_lyrics_world`: `watch_size(el, fn)` (calls `fn` when `el`'s size is first known and
  each time it changes; returns the undo), `sync()` (presses Spotify's own Sync under the
  view's lyrics; nothing without it).
- `t_lyrics`: `{ follow, dispose }`.
- `lyrics_make(breaker, world) -> t_lyrics`.
  - `follow(view)`: the expanded view's element while it is up, else `null`.
  - `dispose()`: stop watching.
- `lyrics_browser_world()`: the real world: a `ResizeObserver`, and
  `.over-cinema-scroll button` (there only while the view shows lyrics).

## Uses
- `sys/breaker` (`guard`), through its `index.ts`.

## Behaviours (one test each)
- **B1** While a view is followed, Sync is pressed when its size is first known (it has
  its cell) and each time it changes (full screen, a border dragged, the window).
- **B2** The same view again is not watched twice; another view, or `null`, ends the
  watch of the one before.
- **B3** `dispose` ends the watch; nothing is pressed afterwards.

## Rules here
- Why: Spotify centres the sung line for the size the view had then (first as tall as the
  window), and scrolls to the next line only while that line starts in a zone it measures
  from the view's height. In a new size the line is off centre or out of sight and Spotify
  stops following; its Sync centres it again. The size of a line is the stylesheet's
  (`core/sheet`: at most 6 % of the view's height), so that the next one lands in the zone.
- Spotify's own control is pressed; its scroller is never moved from here.

## Done when
- `node --test "tests/sys/lyrics/*.test.ts"` and `make check` pass.
