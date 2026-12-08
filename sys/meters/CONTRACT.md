# CONTRACT: sys/meters/

## Job
Show the player's position and volume where Spotify's bars cannot: two vertical
meters (with the 640 px cover) when pane [5] stands as a column, and the bar's
play and volume tags.

## Owns
Per value (no module state): the host the meters sit in, the seek fraction while
dragging, the drags in progress, the hosts given `--tui-cover`; the two meters (`.tui-vm`), and the
`data-tui-play` / `data-tui-vol` tags.

## Publishes (only through `index.ts`)
- `t_meters_player`: Spotify's player (any call may throw: not ready).
- `t_meters_meter`: one meter on the page; setters write only on a change.
- `t_meters_host`: the player pane: `is_column`, `append`, `set_cover`.
- `t_meters_bar`: the now-playing bar: the play button's label and the two tags.
- `t_meters_world`: `player`, `prog`, `vol`, `host()`, `bar()`.
- `t_meters_event`: the player events heard.
- `t_meters`: `{ place, sync_bar, dispose }`.
- `meters_make(breaker, world) -> t_meters` = `{ place, sync_bar, dispose }`.
  - `place()`: put the meters in the host, update them and the cover (each
    layout); `sync_bar()`: the two tags (each tick).
- `meters_browser_world(host, bar_selector) -> t_meters_world`: the real one;
  `host` (the wiring's, from the layout) gives the player pane's element.

## Uses
- `sys/breaker` (`guard`, `later`, `on`), through its `index.ts`.

## Behaviours (one test each)
- **B1** A drag on the seek meter seeks once, on release, to
  `round(fraction * duration)`; a cancelled drag never seeks. Only button 0.
- **B2** While dragging, the seek meter and its time text show where it would
  land, not the position played; after release or cancel, the position again.
- **B3** A drag on the volume meter sets the volume on every move and on
  release; its top is 1, past either end is clamped.
- **B4** The wheel on the volume meter steps it 0.05, within 0 and 1.
- **B5** At volume 0 and 1 the meter's fraction is `0.0000` / `1.0000` and the
  number `0` / `100`; with no duration the seek meter is empty.
- **B6** The meters are written only while the host stands as a column; `place`
  appends them when the host changed or they left the page, else not.
- **B7** The cover is the 640 px picture of a `spotify:image:` URI, set on the
  host; any other value takes it off.
- **B8** `sync_bar` tags the bar playing (`1` when the button says "Pause…") or
  not, and the volume bar with the percentage; with no label, no play tag. The
  player's play / volume / song events do it 50 ms later.
- **B9** The player's progress events update the meters; song and volume events
  the cover too. A player that throws changes nothing.
- **B10** `dispose` removes both meters, every cover and tag, and its player
  listeners.
- **B11** When disposed mid-drag, then the drag's listeners are gone and a release
  seeks nothing (and a move sets no volume).

## Rules here
- The page and Spicetify are reached only through the world.

## Done when
- `node --test "tests/sys/meters/*.test.ts"` and `make check` pass.
