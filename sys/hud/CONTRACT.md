# CONTRACT: sys/hud/

## Job
Dock audio-hud as pane [4]: its pane, the iframe that is the HUD while it is shown and
its server answers, and the player-bar button and Ctrl+Alt+H that show and hide it.

## Owns
Per value (no module state): `shown` (also kept by the world, `tui-hud:shown`),
`offline`, `collapsed`, `probing`, `aliveAt`, the grace timer, the iframe, the button.

## Publishes (only through `index.ts`)
- `t_hud_frame`: the iframe: `remove()`, `set_pointer(on)` (take pointer events or not).
- `t_hud_class`: `"offline" | "collapsed"`, the pane classes that hide it.
- `t_hud_view`: the pane on the page: `el` (what dissolves; the pane element),
  `set_class(name, on)` for `"offline"` / `"collapsed"`, `open_frame()` (the iframe in
  the pane; the "connecting…" line hides), `dock()` (into Spotify's grid if not there),
  `stop()` (dispose: take the dissolve classes off and the pane off the page).
- `t_hud_button`: the player-bar button: `set_active(on)`, `remove()` (may throw).
- `t_hud_world`: `now_ms()`, `probe()` (resolves when the HUD server answers, rejects
  when not, within 3 s), `load_shown()`, `save_shown(on)`, `view`, `make_button(on_click,
  active)` (`null` when Spicetify has none), `key_target` (where Ctrl+Alt+H is heard),
  `on_layout()` (the panes changed: lay them out again).
- `t_hud`: `{ el, is_shown, is_up, show, start, tick, block_pointer, dock, dispose }`.
- `hud_make(breaker, world, dissolver) -> t_hud`.
  - `show(on)`: show or hide (dissolving); `start()`: connect if shown (the first run);
    `tick()`: each second: connect if shown and not connected, else check the server;
    `is_up()`: neither collapsed nor offline; `block_pointer(on)`: the iframe ignores the
    pointer (during a resize drag); `dock()`: keep the pane in Spotify's grid.
- `hud_browser_world(id, hud_url, grid, on_layout) -> t_hud_world`: the real one.
- `hud_url_checked(text, fallback) -> string`: the HUD URL from settings, or `fallback`
  when it is empty or not an http(s) URL (CODE-6: checked at the edge).
- `HUD_ALIVE_MS`: 5000. `HUD_GRACE_MS`: 10000.

## Uses
- `sys/breaker` (`on`, `later`, `cancel`), `sys/dissolve` (`play`), through their `index.ts`.

## Behaviours (one test each)
- **B1** `connect` (from `start` / `tick` / `show`) runs only when shown, with no iframe
  and no probe in flight. When the server answers, then the iframe opens (if still
  shown) and the pane is online; when not, the iframe goes and the pane is offline (not
  during the grace, B8). Each
  change of `offline` lays the panes out again (an error there is ignored: before the
  layout exists).
- **B2** With an iframe, `tick` checks the server at most once per 5000 ms; when it
  doesn't answer, the iframe goes and the pane is offline.
- **B3** `show(false)` dissolves the pane out; only when that is over is it collapsed,
  laid out and its iframe removed, and not at all if it was shown again meanwhile.
  `show(true)` uncollapses, lays out, dissolves in (only when it was hidden), connects.
  Both save `shown` and set the button.
- **B4** Ctrl+Alt+H and the button toggle `shown`; with no button, the key still works;
  other keys do nothing.
- **B5** `is_up` is false when collapsed or offline; `block_pointer` reaches the iframe
  when there is one.
- **B6** `dispose` removes the button (a throwing `remove` is ignored) and stops the view.
- **B7** `hud_url_checked`: an http(s) URL is kept as given; empty, `null`, not a URL, or
  another scheme gives the fallback.
- **B8** A HUD shown at the start is online (in the layout, its "connecting" line
  showing) before any probe answers; with no answer in 10 s it goes offline. A hidden one
  starts offline.

## Rules here
- The page, the server and Spicetify are reached only through the world.

## Done when
- `node --test "tests/sys/hud/*.test.ts"` and `make check` pass.
