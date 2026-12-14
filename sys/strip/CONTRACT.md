# CONTRACT: sys/strip/

## Job
Draw the library lying in a row ourselves, from Spotify's library data: a strip of cards
with a filter field, a kind key and a sort key, in place of Spotify's own list. Behind a
key in the switch row; off, Spotify's list is what shows (decisions/006).

## Owns
Per value (no module state): `on`, the kind and the sort (saved as `<id>:strip`), the
filter text, the items last read, the cards shown, whether it is up, the context last
seen playing, the pending reload, the `failed` count. On the page: `.tui-strip` in the
library's pane, and `data-tui-strip` on that pane while it is up.

## Publishes (only through `index.ts`)
- `t_strip_hit`: what an event in the strip is on: `{ what: "card", uri }`,
  `{ what: "kind" }` or `{ what: "sort" }`.
- `t_strip_view`: our strip: `target` (its events), `field` (a `value` and its events),
  `hit(event)` (or `null`), `show(cards)`, `set_playing(uri, is_paused)` (`""`: none),
  `set_keys(kind, sort)` (the two keys' labels), `scroll_by(px)`, `scroll_home()`.
- `t_strip_world`: `pane()` (the library's pane: `is_row()`; or `null`), `mount(on)`
  (the strip into the pane and the pane marked, or both off; safe to repeat), `view`,
  `load()` (a promise of Spotify's library contents), `on_changed(fn)` / `on_playing(fn)`
  (the library, the player changed; each returns its undo), `playing()` (`{ uri,
  is_paused }`: the context), `open(path)`, `play(uri)`, `toggle_play()`,
  `load_state()` / `save_state(text)`, `button(on_click, active)` (its key: `set_active`,
  `remove`), `placed()` (the panes are to be placed again).
- `strip_make(breaker, world) -> { sync, is_up, failed, dispose }`; `failed()` counts
  the loads Spotify did not answer.
- `strip_browser_world(inputs) -> t_strip_world`: the real one; `inputs`: the owner id,
  `host()` (the library's pane), `make_button`, `placed`.

## Uses
- `sys/breaker` (`on`, `guard`, `later`, `cancel`), `core/library`, through their
  `index.ts`. `data-tui-orient` on the pane is layout's; read only.
- From the wiring: layout's `host_of("lib")`, switch's `strip_key`, arrange's `soon`.

## Behaviours (one test each)
- **B1** Off (the default, and saved text that is no state): `sync` mounts nothing and
  loads nothing.
- **B2** On and the pane a row: `sync` mounts (at every `sync`: React may rebuild the
  pane), loads once, and shows the cards of the answer by the saved kind and sort, with
  the keys' labels.
- **B3** On, but the pane a column or not there: not up. Up again: what was read last
  shows at once, and a new load follows.
- **B4** The key flips `on`: saved, the key lit, `placed` asked.
- **B5** Typing in the field shows the cards filtered at once, from what was read (no
  load), scrolled home. Escape empties a non-empty field, and stops there.
- **B6** The kind key and the sort key each go to the next of their table: saved,
  labelled, shown, scrolled home.
- **B7** A click on a card, or Enter on it, opens its page; a card with none: nothing.
- **B8** A double click on a card plays it; on the one playing: play / pause.
- **B9** The card of what plays is marked, with paused or not: after each show and at
  each player change; no such card: `""`.
- **B10** A library change, or another context starting to play (the order by recents
  moves), loads again 300 ms after the last of a burst; while not up, nothing.
- **B11** An answer that comes after the strip went down, or after a newer load was
  asked, is dropped.
- **B12** A load that fails leaves the cards as they are; `failed` goes up by one.
- **B13** A wheel turned mostly up or down scrolls the strip by that much; mostly
  sideways is left to the browser.
- **B14** `dispose` undoes both subscriptions, ends a pending reload, takes the strip
  and the mark off the page and its key off the row.

## Rules here
- Spotify's nodes are not touched: its list is hidden by the mark, ours stands beside it.
- Text from Spotify (names) goes on the page as text, never as markup.

## Done when
- `node --test "tests/sys/strip/*.test.ts"` and `make check` pass.
