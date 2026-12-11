# CONTRACT: sys/paint/

## Job
Redraw Spotify's gradients as dithers of their own colours (an entity page's header and
the band under it being one gradient, drawn as one ramp).

## Owns
Per value (no module state): the elements already classified (`seen`), those carrying
our dither (`touched`), each known gradient (`info`), the fill last put on an element
(`cur_bg`), the elements whose style Spotify rewrote and the pending frame (`redo`), the
entity ramp's pieces (`ramps`, `ramp_set`), and a memo of the dither images (one page's:
`navigated` empties it).
On the page: `data-tui-dith`, `data-tui-d2`, `--tui-dimg`, `--tui-dbg`, `--tui-dot` (the
stylesheet that applies them is the wiring's).

## Publishes (only through `index.ts`)
- `t_paint_el`, `t_paint_computed`: what it touches on an element and reads from its
  computed style.
- `t_paint_world`: `computed(el, pseudo?)`, `main_view()`, `watch_styles(fn)` (calls `fn`
  with the elements whose `style` changed; gives the watcher: `observe`, `forget` the
  records of our own writes, `stop`), `dot_px`, `count(key)` (`"fast"`, `"full"`,
  `"ramp"`: the wiring's counters), `after_redo()` (the wiring's top bar).
- `paint_make(breaker, world)`, whose value has:
  - `classify(el)`: draw `el`'s gradient, once (the scan calls it).
  - `ramp()`: find the entity header and its band and draw them as one ramp (the scan,
    the 1 s tick, the history listener; and itself after a redo); then let go of what
    left the page (B10).
  - `fill_of(el) -> string | number[] | undefined`: the fill we put on `el` (CSS text, or
    for an entity header's fill Spotify's own `[r,g,b,a]`), which `colour_parse` reads
    (the page tint).
  - `navigated()`: a navigation: everything may be classified again (FLOW-2).
  - `dispose()`: stop watching and take every property and attribute off.
- `paint_browser_world(count, after_redo, dot_px) -> t_paint_world`.

## Uses
- `core/colour`, `core/dither`, `sys/breaker` (`guard`, `next_frame`), through their
  `index.ts`.

## Behaviours (one test each)
- **B1** When Spotify rewrites a touched element's style, then on the next frame (one per
  batch) an element with a known gradient and an inline colour has only that colour read
  again (`fast`); any other is classified afresh (`full`); detached ones are left alone;
  then `ramp()` and `after_redo()`.
- **B2** Our own writes are not news: they cause no redo.
- **B3** A piece of the entity ramp is never classified as a plain gradient, and a
  rewrite of its style keeps the ramp's colours.
- **B4** `dispose` takes the five names above off every element that has them and stops
  watching.
- **B5** A top-to-bottom gradient of 32 px or more on a positioned element without a
  `::before` becomes two colours (`data-tui-d2`); on a static one, or one with a
  `::before`, an SVG image (`data-tui-dith`). A picture in the background stays, alone;
  the shade over a header photo, a sideways, one-colour or lower gradient becomes `none`.
  No gradient: nothing.
- **B6** An element is classified once until `navigated`; a rescan reads Spotify's own
  styles (ours lifted), and takes ours off when the gradient is gone.
- **B7** On an entity page, the header's fill and the band under it are one ramp from the
  header's colour to the page's, other layers of the header get no dots, and `fill_of`
  the fill is the header's colour.
- **B8** On a photo page, the band under the shade starts at Spotify's 70 % tint.
- **B9** A piece no longer part of a ramp is classified as a plain gradient again.
- **B10** At each `ramp`, an element that left the page loses our names and is no longer
  held (`touched` never outgrows the page); back on the page, it is classified afresh.

## Rules here
- The page is reached only through the world and the elements handed in.

## Done when
- `node --test "tests/sys/paint/*.test.ts"` and `make check` pass.
