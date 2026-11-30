# tui-hud

Spotify drawn like a TUI, still used like Spotify: same layout, mouse and controls.
- **Type:** one mono face at one size.
- **Panes:** box-drawing frames with `[n] title` in the top border and status (track count, scroll %,
  time, volume) in the border.
- **Icons:** Nerd Font glyphs instead of Spotify's SVGs.
- **Controls:** `[ bracket ]` buttons, outlined keys, segmented bars.
- **Shading:** 8×8 Bayer dither instead of gradients. On playlist / album / Liked Songs pages the header fill and the action-bar band under it are one continuous ramp from the header's colour to the page (each piece gets its segment of a single linear ramp, overlays inside the header get no dots); artist pages keep the photo sharp and ramp the band under it from the page tint to the page.
- **Colours:** the terminal's ANSI palette by meaning (artist cyan, album magenta, explicit red).
- **Motion:** no tweens (`transition: none`), no hover scale / rotate bumps. Everything that appears or vanishes dissolves through the 8×8 Bayer dither in 16 steps (~180 ms): the sticky top bar and its title, menus, tooltips, the search dropdown, dialogs, the audio-hud pane, and everything Spotify reveals on hover (play / ⊕ / ··· keys on cards, shortcuts, track and list rows, the now-playing panel's header buttons ...). Those are found at load by reading Spotify's own stylesheets for `:hover` / `:focus-within` rules that reveal something hidden at rest (probed with computed style, so hashed class names are used live and never stored), re-read when a new stylesheet chunk loads. Hover highlights (rows, cards, list items, menu items, library items) are one colour, the selection colour, and dissolve in and out as a dithered background in 4 coverage steps (background only, never the text; Home's shortcut tiles switch at once because that page already restyles itself on every hover). `prefers-reduced-motion: reduce` turns the dissolves off. Every observer and timer runs behind a circuit breaker that disposes the extension if one spins.
- **Pictures:** covers, artist photos and Canvas video stay sharp, just framed; text on a photo gets its own label box.

[audio-hud](../audio-hud) is docked inside it as pane `[4]`, above the player bar.

It is a Spicetify **extension**, not a theme: huewire keeps owning `Themes/huewire` (the colours), and this
only does layout from its `--spice-*` colours. The 16 ANSI colours come from huewire's scheme through the
audio-hud server's `/theme`, which allows Spotify's origin only. Gradients are found by computed style, since
Spotify's class names are hashed. Each one is replaced with a dither of its own top colour over its bottom one.

```
./install.sh            # link the extension, enable it, run the HUD server whenever Spotify runs
spicetify apply         # restarts Spotify; needed once to load the extension
node dev.mjs            # hot-load tui-hud.js into the running Spotify over DevTools (port 9223), no restart
node dev.mjs off        # take it out again (also gone on any Spotify reload)
./install.sh --remove
```

**In Spotify**
- `Ctrl+Alt+H` or the bars button in the player bar shows/hides the HUD. Hidden = the iframe is removed, so
  the capture and DSP stop.
- Drag the HUD pane's top border to resize it (kept in localStorage `tui-hud:h`).
- Keys inside the HUD (`1`–`4`, `n`, `f`, `?` …) work once you click into it.
- Another server: `localStorage.setItem("tui-hud:url", "http://127.0.0.1:7788/?embed=1")` in DevTools.

**How the HUD gets in**
- The pane is an iframe of `http://127.0.0.1:7787/?embed=1`: the HUD runs unchanged on its own origin
  (its worker, SSE and `/pcm`), so it passes the server's Host check and needs no CORS.
- `?embed=1` makes the page ignore the server's KWin `vis` signal, which is about the standalone window.
- `tui-hud-watch.service` runs `spotify-watch.sh`, which starts `audio-hud.service` (`audio-hud serve`) when
  a `spotify` process appears and stops it after Spotify exits. It keeps the server through a quick
  restart. When the server is down the pane says so and retries every 2 s.
- The standalone `audio-hud` window still works; while the service runs, it gets the service's server
  (same port).

**Selectors** come from Spotify 1.3.8's `data-testid`s, aria labels, `#main-view`, `#Desktop_LeftSidebar_Id`,
`#global-nav-bar` and the root grid's area names. Hashed class names are never used, so most of it should
survive Spotify updates.
