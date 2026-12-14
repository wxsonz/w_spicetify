# 006 The library in a row can be drawn by us, from Spotify's data

Status: trial (the owner asked for it, 2026-12-14); behind a key, off by default
Date: 2026-12-14

## Context
Until now every pane was Spotify's own DOM, restyled and tagged (AGENTS.md: "never move
or rebuild its nodes"). For the library lying in a row that costs a lot:
- Spotify's list is a vertical virtual list. The shelf turns its scroller a quarter,
  scales it, turns each cover back, and corrects what the list measures about itself
  (decisions/004). Each of these was found by a bug.
- What Spotify renders in the pane is Spotify's: its rows, hover layers and scrollbar
  library are restyled with the rest of the page, and nothing of ours can make them
  cheaper than plain Spotify (decisions/005 brought the theme down to that floor).

Spotify's client keeps the library itself, and Spicetify reaches it:
`Spicetify.Platform.LibraryAPI.getContents` gave all 201 items (name, uri, picture,
owner, pinned, added) in 16 ms, and `getEvents()` reports changes. So no cache of our
own is needed: the client is the cache.

## Choice
`sys/strip` draws the row itself, from `core/library`'s cards:
- Spotify's list stays where it is, untouched, and is not rendered while the strip is up
  (`data-tui-strip` on the pane: `display: none` on its `nav`). The rule holds as "its
  nodes are never moved or rebuilt"; ours stand beside them.
- One fetch, then everything (kind, order, filter text) is worked out from what was
  read; a library change or another context starting to play fetches again.
- A key in the switch row, `[strip]`, turns it on and off; off, the shelf is as before.
  It applies only while the library lies in a row.
- All ~200 cards are real elements (no virtual list); pictures load lazily.

## What this costs
- Spotify's own pane features are not there: the context menu, drag and drop, multiple
  selection, pinning, opening a folder in place, Create. Each would have to be written.
- `LibraryAPI` is Spotify's internal, undocumented interface. A Spotify update can
  change it; then the strip is empty or stale (`failed()` counts loads that threw), and
  the key turns it off.
- Liked Songs is not in `getContents`; `core/library` adds it, first, with its English
  name.

## Not chosen
- A client outside Spotify (Web API and a separate player): the home feed and most
  pages have no public API, and playback would have to be solved again.
- Our own renderer for the main view: dozens of page types; that is most of Spotify.
- A virtual list of our own: 200 cards of four elements are cheaper than the machinery.

## To decide after the trial
Whether it stays, becomes the default for a row, and which of the missing features are
worth writing. Measure with the sweep of decisions/005 and one along the strip itself.

## Measured (2026-12-14, window on screen, after decisions/008)
A 4 s pointer sweep along the library's row:

| | busy | restyle | layout | frames drawn | tasks over 16 ms |
|---|---|---|---|---|---|
| the strip | 54 % | 105 ms | 38 ms | 629 | 0 |
| Spotify's list as the shelf | 96 % | 408 ms | 717 ms | 287 | 46 |

(One more long task in each is the trace starting.) The idle page is the same with either.
Before decisions/008 the strip made each change anywhere in the page dearer than the
shelf did (45-55 ms a second against about 30), its 202 cards being laid out again each
time. The sweep over Home's tiles does not touch the library: decisions/007.

