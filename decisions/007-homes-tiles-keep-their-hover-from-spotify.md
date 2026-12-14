# 007 Home's shortcut tiles keep their hover from Spotify

Status: accepted as a trial (the owner still saw the stutter of decisions/005, 2026-12-14)
Date: 2026-12-14

## Context
After decisions/005 the sweep over Home's eight shortcut tiles still dropped frames, in
plain Spotify too. The profile of that sweep says why. Each tile has `onMouseEnter` and
`onMouseLeave`: they set the colour Home's header takes, and for that Spotify renders the
whole of Home again, with a tooltip for the tile's play key on top (each one measures the
page). Over the 4 s of the sweep, about eleven tiles:

| | Spotify's render | restyle | frames drawn |
|---|---|---|---|
| before (tui-hud, HUD shown) | 990 ms | 550 ms | 270 |
| with sys/quiet | 4 ms | 140 ms | 590 |

(plain Spotify, no theme: 590 ms of render for the same sweep.)

The tile's highlight and its play key are CSS (`:hover`), not these handlers.

## Choice
`sys/quiet` stops `mouseover`, `mouseout`, `pointerover` and `pointerout` in the tiles'
grid before React hears them (a capture listener on `window`). Where the pointer crosses
the grid's edge, the event of the element outside is sent again with no related target,
so to React the pointer left the window and came back: nothing outside stays hovered, and
no tile is ever entered.

## Cost
- Home's header no longer takes the colour of the hovered tile, and with it the page
  tint that followed it.
- The play key on a tile has no tooltip.
- An event is kept from Spotify: the first place where tui-hud does more than restyle
  and tag. AGENTS.md now asks for a decision for each such place.
- The grid is found by `[data-testid="shortcut-background"]` inside a `section` of
  `[data-testid="home-page"]`; if Spotify renames either, the tiles stutter as before
  and nothing else breaks.
- The events sent again are not trusted ones (`isTrusted` is false).

## Not chosen
- Stopping only the events inside the grid: the tile first entered from outside would
  keep Home's colour until the pointer came in again.
- Replacing the handlers on Spotify's nodes: that is React's own data.
