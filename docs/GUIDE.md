# tui-hud

[![check](https://github.com/wxsonz/w_spicetify/actions/workflows/check.yml/badge.svg)](https://github.com/wxsonz/w_spicetify/actions/workflows/check.yml)

Spotify drawn like a TUI, still used like Spotify: same layout, mouse and controls.
- **Type:** one mono face at one size.
- **Panes:** box-drawing frames with `[n] title` in the top border and status (track count, scroll %,
  time, volume) in the border.
- **Icons:** Nerd Font glyphs instead of Spotify's SVGs.
- **Controls:** `[ bracket ]` buttons, outlined keys, segmented bars.
- **Shading:** 8×8 Bayer dither instead of gradients. On playlist / album / Liked Songs pages the header fill and the action-bar band under it are one continuous ramp from the header's colour to the page (each piece gets its segment of a single linear ramp, overlays inside the header get no dots); artist pages keep the photo sharp and ramp the band under it from the page tint to the page.
- **Colours:** the terminal's ANSI palette by meaning (artist cyan, album magenta, explicit red).
- **Motion:** no tweens (`transition: none`), no hover scale / rotate bumps, but one glide: the panes move to a new arrangement in 180 ms ([decisions/003](../decisions/003-panes-glide-to-a-new-arrangement.md)). Everything that appears or vanishes dissolves through the 8×8 Bayer dither in 16 steps (~180 ms): the sticky top bar and its title, menus, tooltips, the search dropdown, dialogs, the audio-hud pane, and everything Spotify reveals on hover (play / ⊕ / ··· keys on cards, shortcuts, track and list rows, the now-playing panel's header buttons ...). Those are found at load by reading Spotify's own stylesheets for `:hover` / `:focus-within` rules that reveal something hidden at rest (probed with computed style, so hashed class names are used live and never stored), re-read when a new stylesheet chunk loads. Hover highlights (rows, cards, list items, menu items, library items, Home's shortcut tiles) are one colour, the selection colour, switched at once (background only, never the text). On Home's shortcut tiles Spotify itself is not told of the hover, because it draws all of Home again at each tile ([decisions/007](../decisions/007-homes-tiles-keep-their-hover-from-spotify.md)): the highlight and the play key show as before, but the page's colour no longer follows the tile and that play key has no tooltip. `prefers-reduced-motion: reduce` turns the dissolves off. Every observer and timer runs behind a circuit breaker that disposes the extension if one spins.
- **Pictures:** covers, artist photos and Canvas video stay sharp, just framed; text on a photo gets its own label box.

[audio-hud](https://github.com/wxsonz/audio-hud) is docked inside it as pane `[4]`, above the player bar.

It is a Spicetify **extension**, not a theme: [huewire](https://github.com/wxsonz/huewire) keeps owning `Themes/huewire` (the colours), and this
only does layout from its `--spice-*` colours. The 16 ANSI colours come from huewire's scheme through the
audio-hud server's `/theme`, which allows Spotify's origin only: asked every 3 s, and when huewire recolours
the page every 250 ms (for 10 s at most) until the new scheme is there. Gradients are found by computed style,
since Spotify's class names are hashed. Each one is replaced with a dither of its own top colour over its
bottom one, drawn again when huewire recolours the page.

```
./install.sh            # build, link the extension, enable it, run the HUD server whenever Spotify runs
spicetify apply         # restarts Spotify; needed once to load the extension (and after a rebuild, to keep it)
node dev.mjs            # build, then hot-load into the running Spotify over DevTools (port 9223), no restart
node dev.mjs off        # take it out again (also gone on any Spotify reload)
make check              # typecheck, build, tests, shape checks
make install            # check, then copy the new bundle into Spotify for its next start (no restart now)
make pin > a.txt        # what it sets in the running Spotify, to diff before / after a change
./install.sh --remove
```

**Code:** TypeScript, one job per folder: `core/` is the pure logic, `sys/` does each job in
Spotify's page, and `tui-hud.ts` only wires them ([FIELDS.md](../FIELDS.md)). esbuild bundles it all
into `build/tui-hud.js`, the one file Spotify loads (not in git). The folders and the rules they
follow: [AGENTS.md](../AGENTS.md), [decisions/](../decisions/).

**In Spotify**
- **The switch row** in the top bar, after the back / forward keys: `[hud] [strip] [spotify] [shelf] [deck] [own]`.
  The lit key is what is shown.
  - `[hud]` (or `Ctrl+Alt+H`) shows/hides the HUD. Hidden = the iframe is removed, so the capture and DSP stop.
  - `[strip]` (a trial, off at first; `tui-hud:strip`): while the library lies in a row, tui-hud draws it itself
    from Spotify's library data instead of restyling Spotify's list
    ([decisions/006](../decisions/006-the-library-strip-is-drawn-by-us.md)). A head on the left: a filter field
    (name or maker, narrows at once; Esc empties it), a kind key (all → playlists → albums → artists → podcasts)
    and a sort key (recents → added → a-z → creator). Then the covers, as tall as the strip; from 120px of
    height each has its name and a line under it. Click (or Enter) opens, double click plays (or pauses what
    plays), the wheel moves along. What plays has a second line in its border. Not there yet: Spotify's
    right-click menu, drag and drop, pinning, folders opened in place. Off, the shelf below is what shows.
  - The others switch the arrangement of the panes, which glide to their new places; `Ctrl+Alt+1`…`4` do the same.
    `spotify` is Spotify's own; `shelf` has the library as a strip of covers on top, main and the HUD side by side
    under it, now playing down the right and the player along the bottom; `deck` is five full-height columns
    (library, standing player, main, HUD, now playing). `own` is the last arrangement you made by hand that is none
    of these (it shows once there is one, `tui-hud:own`), so a preset never loses it.
- With no audio-hud server the HUD's pane is not there at all (out of the layout, the
  rest takes its space); it is probed every second and comes back by itself when the server does.
- **Resize.** Every border between two panes is a handle (it lights up under the pointer): drag it to resize, double-click
  to let a pinned size go. It resizes the side with a size of its own and leaves the side that takes the rest:
  sidebars through Spotify's own resizer (so collapsing the library still works), the HUD and the column player
  through their sizes (`tui-hud:h` / `tui-hud:w` / `tui-hud:pw`), anything else by pinning that grid track
  (`tui-hud:sizes`). The last track that takes the rest is never pinned. The labels on a border stay draggable.
- **Layout.** The five panes (`[1]` lib, `[2]` main, `[3]` right sidebar, `[4]` audio-hud, `[5]` player) can go anywhere:
  - drag a pane by its `[n]` title onto another pane: near an edge docks it on that side, the middle swaps the two;
    onto the window's outer 24px it docks along that whole side. `Esc` cancels.
  - `Ctrl+Alt+arrow` swaps the active pane (the last one clicked) with its neighbour that way;
    `Ctrl+Alt+Shift+arrow` moves it to that side of the window; `Ctrl+Alt+0` restores the default
    (the `spotify` key of the switch row).
  - The layout is a split tree (like tmux) compiled to Spotify's own root grid, saved in localStorage
    `tui-hud:layout`. In a column the HUD gets `data-tui-orient="col"` and a width, so a vertical audio-hud
    layout can key off its own viewport.
  - Each pane has a design for standing the other way round:
    - `[5]` player as a column: progress is a meter down the left (fills top → bottom, elapsed above,
      length below; click or drag to seek), volume a fader up the right (fills bottom → top; click, drag or
      wheel ±5). Between them the cover at 640px, the title, the transport keys and the other keys.
    - `[3]` now-playing view as a row: its sections flow into 340px columns, read left to right (scrolls sideways).
    - `[1]` library as a row: the collapsed (covers-only) library becomes a sideways shelf of covers as tall as the
      strip (drag its border to size them); the wheel moves it along. Covers load their 640px file, so they stay
      sharp. (Spotify's list is virtualized, so its scroller is turned a quarter and scaled up, covers turned back.)
      Expanded (click Your Library), the header is a column on the left: title with `+`, the filter chips on one
      line, then a filter field and the sort key (ours, wired to Spotify's own: typing filters the library, the key
      opens Spotify's sort menu); each item is a card, cover over name and description: a click anywhere on it
      opens the item, the `▶` that shows in the middle of a hovered cover plays it. Spotify's full-window
      library (`⤢`) cannot lie in a strip: in a row its key is hidden and the library is kept at sidebar size.
  - Spotify's takeovers stay panes, placed from the current layout. The expanded now-playing view (`⤢` in `[3]`, or
    the lyrics card's full-screen key) is `[3]` grown to the biggest rectangle of whole panes that leaves the
    player and the HUD out; the panes it covers are hidden while it is up, the rest stay. The HUD is never hidden:
    while the view is up it moves to a strip on top of the player (your saved layout is untouched, and is back when
    the view closes).
    It follows Spotify's state on `<html>` (`data-cinema-npv-*`). Spotify's slide (View Transitions) is off: the view
    dissolves in, and on the way out the panes under it dissolve back. The lyrics screen takes `[2]`'s cell. The nav,
    the player bar and the view's header no longer fade out when the mouse rests.
    Lyrics in the view (its lyrics key, or the lyrics card's cinema and full-screen keys) are sized to it: Spotify
    sets them for a view as tall as the window, and stops following the song when the next line starts outside
    a zone it measures from the view's height. A line is at most 6 % of the view's height, and Spotify's own Sync
    is pressed whenever the view gets a new size (opened, full screen, a border dragged). The panes under the view
    have no borders to drag while it is up.
  - An axis with no pane that takes the rest gives it to one (the HUD if it owns a track, which then fills it, else
    the last track that sizes to content), so Spotify's banner / nav rows never soak up the spare room.
- Keys inside the HUD (`1`–`4`, `n`, `f`, `?` …) work once you click into it.
- Another server: `localStorage.setItem("tui-hud:url", "http://127.0.0.1:7788/?embed=1&only=spotify")` in DevTools.

**How the HUD gets in**
- The pane is an iframe of `http://127.0.0.1:7787/?embed=1&only=spotify`: the HUD runs unchanged on its own
  origin (its worker, SSE and `/pcm`), so it passes the server's Host check and needs no CORS.
- `?embed=1` makes the page ignore the server's KWin `vis` signal, which is about the standalone window.
- `only=spotify` makes the pane listen to Spotify alone, always: the source picker of the standalone window
  (`f`) does not change what the pane hears, and the pane's own picker shows the choice without changing it.
- `tui-hud-watch.service` runs `spotify-watch.sh`, which starts `audio-hud.service` (`audio-hud serve`) when
  a `spotify` process appears and stops it after Spotify exits. It keeps the server through a quick
  restart.
- The standalone `audio-hud` window still works; while the service runs, it gets the service's server
  (same port).

**Selectors** come from Spotify 1.3.8's `data-testid`s, aria labels, `#main-view`, `#Desktop_LeftSidebar_Id`,
`#global-nav-bar` and the root grid's area names. Hashed class names are never used, so most of it should
survive Spotify updates.

## License

MIT, see [LICENSE](../LICENSE).
