# 005 No `:has()` on the root grid, no page-wide variable that changes on hover

Status: accepted (the owner reported stutter on hovering Home's shortcut tiles, 2026-12-14)
Date: 2026-12-14

## Context
Measured with a 4 s pointer sweep over Home's eight shortcut tiles (DevTools trace, main
thread; "restyled" is the elements whose style was worked out again):

| state | busy | tasks over 33 ms | restyled |
|---|---|---|---|
| plain Spotify | 62-63 % | 9-14 | 13-15 k |
| tui-hud, HUD hidden, before | 69 % | 35 | 65 k |
| tui-hud, HUD shown, before | 82-87 % | 32-34 | 88-98 k |

tui-hud's own JavaScript was about 30 ms of the 4 s. The time was the browser's, restyling
the page, and Spotify's scrollbar library (OverlayScrollbars) waiting for it: it measures
its scrollers at each change inside them, and a measure first finishes every pending
restyle.

Two rules of ours made each hover restyle thousands of elements:
- `--tui-page-dark` was an inline variable on `#main-view`. Home changes its colour with
  the hovered tile, the tint follows, and a variable is inherited: every element of the
  page was restyled, twice a hover.
- sys/layout's sheet had `[data-tui-grid]:has(> [data-tui-overlay][data-tui-pane]) ...`.
  Spotify's own sheets have `:hover` inside `:has()`, so the browser re-checks every
  `:has()` anchor above a hovered element; an anchor followed by more selector (ours, the
  grid) has its whole subtree restyled: the whole page, at every hover.

## Choice
- The tint is a rule of its own stylesheet (`#<id>-tint`) on the elements that draw it
  (core/sheet's `SHEET_TINTED`, pinned by a test), not a variable on the main view.
- The grid carries `data-tui-taken` while a takeover is framed (sys/layout's `mark_taken`,
  after each layout and each frame pass); the sheet tests that attribute.
- From now on: no `:has()` on an element that holds a large part of the page unless it is
  the rule's last part and its argument is cheap, and no inherited variable on such an
  element that changes while the pointer moves.

## Result (same sweep)
| state | busy | tasks over 33 ms | restyled |
|---|---|---|---|
| tui-hud, HUD hidden, after | 55 % | 8 | 14 k |
| tui-hud, HUD shown, after | 68-69 % | 14 | 18.5 k |

## Cost
- `SHEET_TINTED` must list every element a rule draws the tint on; a rule added without it
  shows the plain background there. core/sheet's B7 fails until both are brought up to date.
- What is left is Spotify's own (plain Spotify drops frames on this sweep too), and with the
  HUD shown its measures take longer (layout 0.8 s of the 4 s against 0.46 s): not looked into.
  Looked into later: decisions/007 (Spotify's render at each tile) and decisions/008 (the
  layout).
