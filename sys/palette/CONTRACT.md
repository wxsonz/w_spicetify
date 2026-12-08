# CONTRACT: sys/palette/

## Job
Poll huewire's theme from the HUD server and set the six ANSI accents as
`--tui-<accent>` properties on the page.

## Owns
Per poller value (no module state): the last theme text applied (`themeText`).

## Publishes (only through `index.ts`)
- `t_style_target`: what it writes to: `setProperty(name, value)`,
  `removeProperty(name)` (the page's `document.documentElement.style`).
- `t_palette_world`: what the outside gives: `fetch_text(url)` (the body as text; rejects
  when the server doesn't answer), `is_dark()` (the page prefers a dark scheme), `style`.
- `t_palette_poller`: `{ poll, start, dispose }`.
- `palette_make(breaker, world, theme_url) -> t_palette_poller`.
  - `poll() -> Promise<void>`: fetch the theme once and apply it.
  - `start()`: poll now, then every 3000 ms through the breaker (`every`, limit 20).
  - `dispose()`: stop the tick and remove the six properties.
- `palette_browser_world() -> t_palette_world`: the real one.
- `PALETTE_POLL_MS`: 3000.

## Uses
- `core/palette` (`palette_from_theme`), `sys/breaker` (`t_breaker`), through their
  `index.ts`.

## Behaviours (one test each)
- **B1** When the theme text has a palette, then the six `--tui-<accent>` properties
  are set to it, dark or light by `is_dark()` at that moment.
- **B2** When the text is the same as last time, then nothing is read or written; a
  changed text is applied again.
- **B3** When the fetch rejects, or the text has no palette, then nothing is written and
  `poll` doesn't throw. A text with no palette is still remembered (as before).
- **B4** `start` polls at once, then every 3000 ms through the breaker.
- **B5** `dispose` stops the tick and removes the six properties, set or not (as the old
  dispose did).
- **B6** When a poll lands after `dispose`, then it writes nothing and doesn't remember
  the text (a reload during the fetch leaves no accents behind; D's bug 1).

## Rules here
- The page (fetch, `matchMedia`, the style) is reached only through the world.

## Done when
- `node --test "tests/sys/palette/*.test.ts"` and `make check` pass.
