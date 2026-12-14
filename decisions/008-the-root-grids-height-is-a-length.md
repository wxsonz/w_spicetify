# 008 The root grid's height and min-height are lengths, not Spotify's 100%

Status: accepted (found while measuring decisions/007, 2026-12-14)
Date: 2026-12-14

## Context
Every change of layout anywhere in Spotify's page cost 11 to 30 ms, however small: one
character of the player's clock (Spotify writes it once a second while a song plays), one
card's text. Measured as the time of a forced layout after changing that one text, the
window on screen:

| | one text changed |
|---|---|
| tui-hud | 11-30 ms |
| plain Spotify (tui-hud unloaded) | 14-16 ms |
| a box outside the root grid | 0.1-0.2 ms |

In a trace of the idle page it showed as one layout of 28 to 55 ms each second (22 dirty
objects of 5000), more with the library strip up: the stutter the owner saw, on hover
or not.

What was tried, on the running page:
- `contain: strict` or `contain: layout` on the changed element, on the panes: no change.
- Any pane taken out (`display: none`): cheaper by about that pane's share, so each
  pane's content was laid out again every time.
- The grid's rows as fixed lengths in place of `minmax(0, 1fr)`: 0.5 ms. The `auto` rows
  and the columns made no difference.
- The grid's height, or `.Root`'s, as `100vh` in place of Spotify's `100%`: 0.5 ms, with
  the tracks as they were. The same on `#main`, `body` or `html`: no change.
- That held for some minutes only: after the strip was switched and the pointer swept
  along the library, the cost was back (24 ms) with the height still `100vh`. Spotify
  also gives the grid `min-height: 100%`; with that as `0` too it stayed at 0.5-0.9 ms
  through the same steps and after.

So a flexible row in a grid whose height or min-height is a percentage makes the browser
lay the panes out again at every change under the grid. Why inside the browser was not
looked into; the measurements are what this rests on. A change of the grid's own style
makes the next layouts cheap for a while whatever it is, so a fix here is only shown by
measuring again after the page has been used.

## Choice
core/sheet's rule for the root grid sets `height: max(100vh, 600px)` (600px is the `body`'s
own `min-height`) and `min-height: 0`. The geometry is the same to the pixel. core/sheet's
B8 keeps a percentage from coming back in either.

## Result
| | before | after |
|---|---|---|
| one text changed | 11-30 ms | 0.5-0.9 ms |
| idle page, 3.2 s: layouts over 20 ms | 3 | 0 |
| idle page, 3.2 s: layout in all | 115-161 ms | 29-31 ms |

## Cost
- If Spotify ever puts something above or below the root grid inside `body`, the grid is
  as tall as the window all the same and would overflow by that much.
