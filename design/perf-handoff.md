# Perf handoff: Spotify stutter with tui-hud + docked audio-hud (2026-12-01)

For the audio-hud migration owner (`../audio-hud@code-book`) and huewire's owner.
Written by the spicetify-theme team. **We did not edit anything in audio-hud or huewire.**

## What we measured

Method: CDP on Spotify's DevTools port 9223, `Tracing` with `devtools.timeline`, 5 s, Spotify playing, on Liked
Songs. "Busy" = sum of main-thread `RunTask`. Scripts used: a 40-line Node CDP client (same shape as `dev.mjs`).

| state (music playing, no input, 5 s) | main thread busy | frames (commits) | layout | commit + layerize |
|---|---|---|---|---|
| tui-hud + audio-hud pane shown | 1910 ms (38 %) | 943 (~190 Hz = panel rate) | 416 ms | 600 ms |
| tui-hud, pane hidden (iframe removed) | 299 ms | 2 | 0 | 4 ms |
| no tui-hud | 65 ms | 1 | 0 | 1 ms |

- The pane is an iframe of `http://127.0.0.1:7787/?embed=1`. `/json` shows **no separate iframe target**: the HUD runs
  on **Spotify's own renderer main thread**. `hud.js` functions (`drawRhythm`, `drawStereo`, `rgba`) appear in
  Spotify's CPU profile.
- Each HUD frame makes Spotify's whole page (≈2170 layout objects) commit and layerize. That is the stutter.

## Request 1: audio-hud, `ui/schedule` (contract change, owner decides the wording)

Cause in old `hud.ts:2000`: `requestAnimationFrame(frame)` is re-armed every frame **before** the
`ts - lastRender < gate` check, so with `FAST_FPS = 60` the page still wakes at the panel's rate (~190 Hz here),
and every wake is a full lifecycle for the embedding page.

The rewrite keeps the same behaviour: `ui/schedule/CONTRACT.md` **B2** says "a drawer not yet due stays dirty and
keeps a frame requested", and **B6** re-marks clocks every frame while playing. So while music plays, a frame is
requested on every vsync.

Proposed B2: *a drawer not yet due stays dirty and its frame is requested when it becomes due (one-shot timer to the
earliest due time, then `request_frame`), not on every vsync.* That conflicts with the folder rule "no
`setTimeout` loop". A single one-shot timer to the next due time is not a loop, but that is the owner's call. A fit
with the existing `deps`: inject `set_timer(fn, ms)` / `clear_timer(id)` next to `request_frame` / `cancel_frame` /
`now_ms`, so tests stay deterministic. B1 (true idle draws nothing) is already right. The leftover wake rate comes
from B2 + B6 while playing or gliding.
Re-measure: 5 s trace, music playing, no input, pane shown, should show ~60 commits/s, not ~190.

No change asked to the `?embed=1` URL contract.

## Request 2: huewire, Spotify launch flags (tested: works)

Out-of-process iframes take the HUD off Spotify's main thread entirely. **Tested 2026-12-01** with a one-off manual
launch, no file edited: `/opt/spotify/spotify --remote-debugging-port=9223 --site-per-process`. `/json` then lists
the HUD as `"type": "iframe"` (its own renderer process), and the pane draws normally.

| music playing, no input, pane shown, 5 s | Spotify main thread busy | frames (commits) |
|---|---|---|
| without the flag | 1910 ms | 943 |
| with `--site-per-process` | 199–250 ms | ~20 |

To keep it, the flag belongs in the `spotify.desktop` Exec line that huewire's settings install records and
restores (`~/.local/share/applications/spotify.desktop`). Change it through huewire, not by hand. Spotify is
running with the flag now only because of the test, and the next launch from the menu drops it.
Request 1 is still worth doing: the HUD's own process keeps waking at the panel rate, which costs the GPU process and
battery even when it no longer stalls Spotify.

## What we change in spicetify-theme (`tui-hud.js` only)

Measured separately, with the pane hidden so only the theme counts:
- Scroll, 3 s: the theme's JS is about 2 ms, and it drops no more frames than plain Spotify. No change needed.
- Hover sweep over rows, 3 s: style recalc 1.6 s vs 0.3 s, paint 1.2 s vs 0.4 s, 9–16 vs 2 frames over 33 ms.
  We bisected this to the row/card highlight dissolve: `tui-hl-in/out` animating `--tui-hl` / `--tui-hli`.

Changes (status filled in as they land):
- [x] Hover highlight switched at once, in the selection colour (lead: "do whatever", we picked the recommended
  option). `HL_STATIC` folded into `HL_HOSTS`; the `tui-hl-in/out` keyframes, `@property` registrations, tile cache
  and the 3 s `applyDis` on the theme tick are gone. Reveal dissolves (keys, menus, bar, pane) are unchanged.
  Hover sweep, pane hidden, 3 s: style 1.6–1.75 s → 0.34–0.36 s (plain Spotify 0.3 s), frames over 33 ms 9–16 → 0–1
  (plain 2).
- [x] `queueScan` schedules `flush` for Text-node mutations (our own footer text): now skipped.
- [x] `probeHover` re-probed `"no"` candidates every time, which made the history reset (`"no"` → `""`) dead
  code. Now `"no"` is skipped until a navigation resets it.
  Result of both, music playing, no input, pane hidden, 5 s: tui-hud's main-thread busy went from 299 ms to 93–104 ms (plain
  Spotify 65 ms). Hover rules found after reload: 17, unchanged in kind.

None of these touch the iframe, its URL, its server or the pane's DOM contract (`#tui-hud`, `tui-hud:*`
localStorage keys).
