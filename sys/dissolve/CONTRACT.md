# CONTRACT: sys/dissolve/

## Job
Play the dither dissolve on an element (in or out) by putting the classes that run the
animation on it, and always take them off again.

## Owns
Per value (no module state): the dissolves playing, each element's timer and classes.

## Publishes (only through `index.ts`)
- `t_dissolve_el`: what it touches on an element: its `classList` (`add`, `remove`).
- `t_dissolver`: `{ play, end, dispose }`.
- `dissolve_make(breaker, world, duration_ms) -> t_dissolver`; `world` gives
  `reduced_motion()` (the user asks for less motion) and `restart(el)` (force a reflow,
  so an animation cut short starts again).
  - `play(el, dir, opts?)`: `dir` is `"in"` or `"out"`, `opts` is `{ extra?: string[],
    after?: () => void }`: `tui-in` or `tui-out` (and `extra`) on `el` for
    `duration_ms` + 20 ms, then off, then `after`. `null` is ignored.
  - `end(el)`: take a playing dissolve off now (its `after` doesn't run).
  - `dispose()`: end every dissolve playing.
- `dissolve_browser_world()`: the real world.

## Uses
- `sys/breaker` (`later`, `cancel`), through its `index.ts`.

## Behaviours (one test each)
- **B1** When an element is dissolved again while one is playing, then the first ends
  first: its classes come off, its timer is cancelled, its `after` never runs.
- **B2** The classes stay on for `duration_ms + 20` ms (a breaker `later`, named
  `dissolve-end`), then come off, then `after` runs.
- **B3** When motion is reduced, then no class goes on and `after` runs at once.
- **B4** `dispose` takes the classes off every element still dissolving and cancels its
  timer; no `after` runs.
- **B5** The element is restarted (reflowed) before its classes go on; `extra` classes
  go on and off with them; a `null` element is ignored.

## Rules here
- The page is reached only through the world and the element's `classList`.

## Done when
- `node --test "tests/sys/dissolve/*.test.ts"` and `make check` pass.
