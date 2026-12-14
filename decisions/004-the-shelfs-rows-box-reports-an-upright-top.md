# 004 The shelf's rows' box reports an upright top

Status: accepted (the owner reported the shelf not loading past its first rows, 2026-12-14)
Date: 2026-12-14

## Context
The library lying in a row is Spotify's own vertical list, its scroller turned a quarter
and scaled (core/sheet). Spotify's list is virtual: it renders the rows around the place
it is scrolled to, and in Spotify 1.3.8 it reads that place as

    scroller.getBoundingClientRect().top - rows_box.getBoundingClientRect().top

A box turned a quarter moves along the strip when scrolled, not up: the difference stays
near 0, the list believes it is at its start, and only its first 34 rows are ever
rendered. The rest of a 202-item library showed as empty placeholders.

## Choice
- While the library is a shelf, the rows' box (the list's
  `[role="grid"] > div > [role="presentation"]`) gets a `getBoundingClientRect` of its own,
  set on the node: its real box, with the top it would have standing upright,
  scroller top + (its left - scroller left) / k. `data-tui-stood` marks it.
- Off the shelf and on dispose the property is deleted: the node answers as any other.
- A box newly stood is woken (`data-tui-wake`, two frames): the list recomputes only when a
  hidden end of its rows comes into view, so both ends are taken out and put back.

## Why
- The rule here is restyle and tag, never move or rebuild Spotify's nodes. No node is moved
  or rebuilt; this goes one step past tagging, on one node, and is recorded for that.
- No stylesheet can do it: the reading is of the screen, and any layout that makes the box
  move up the screen takes it out of a strip one row tall.
- The other ways are worse: patching Spotify's module (its ids change every release), or
  rendering the shelf ourselves (rebuilding React's nodes, losing its menus, drag and
  selection).

## Cost
- It depends on how Spotify's list reads its place. Another reading (say `scrollTop`) needs
  no help and ours does no harm; one that asks this node for its box for another reason
  gets a top that is not on the screen.
- A release that changes the list's structure leaves `rows()` null: the shelf then shows its
  first rows only, as before this decision.
