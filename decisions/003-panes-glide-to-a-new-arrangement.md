# 003 The panes glide to a new arrangement

Status: accepted (the owner asked for a smooth re-arrange, 2026-12-14; how was left open)
Date: 2026-12-14

## Context
The look has no tweens: what appears or vanishes dissolves through the dither, and
Spotify's own View Transitions are switched off. A new arrangement of the panes (a preset
from the switch row, a title dropped, a move key) neither appears nor vanishes: every pane
is still there, somewhere else, and the grid changed in one frame. With presets one click
apart, that jump is what the owner called not smooth.

## Choice
- `sys/layout`'s `set_tree` applies another arrangement inside `world.glide`. In the
  browser that is one View Transition (`document.startViewTransition`): each pane is named
  while `data-tui-glide` is on `<html>`, and the browser moves and resizes its picture from
  the old box to the new one in the dissolve's length (180 ms), old fading into new.
- Spotify's slides stay off: the rule that kills them now applies outside
  `data-tui-glide` only.
- Not glided: a border being dragged (it follows the pointer already), the HUD shown or
  hidden and the expanded view (they appear or vanish: they dissolve), the same
  arrangement asked for again, and anything under `prefers-reduced-motion: reduce`.
- Bends the look's "no tweens" for this one case.

## Why
- A dissolve says "this is new"; the panes are not. The owner's audio-hud glides its
  modules for the same reason (its decision 012, FLIP, 180 ms).
- A View Transition needs no node moved and no transform on Spotify's elements (the sheet
  pins `transform: none !important` on several, which beats an animation of ours), and its
  pictures are drawn by the compositor.

## Cost
- The page takes no pointer input while a glide runs (180 ms).
- A pane that turns from a row into a column is stretched on the way.
- `change` runs a frame after `set_tree` returns; `layout.tree()` is the old tree until then.
