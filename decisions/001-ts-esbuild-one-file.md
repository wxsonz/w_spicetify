# 001 TypeScript folders bundled by esbuild into the one file Spotify loads

Status: accepted
Date: 2026-12-09

## Context
Spicetify loads an extension as one JavaScript file. The extension had grown to one
1,900-line closure (`tui-hud.js`) with ~215 names sharing state, so no part of it could be
tested or read on its own, and layout bugs ("hardcoded, not following the layout") hid in it.

## Choice
- Code lives in folders (`core/` pure, `sys/` touching Spotify's DOM) with contracts, and
  `tui-hud.ts` wires them. esbuild 0.28.2 bundles it to `build/tui-hud.js` (generated, not
  in git); `install.sh` builds and links that file. Book TS-1; exact versions, lockfile in git.
- `typescript` 7.0.2 and `@types/node` for `tsc --noEmit` (TS-4).
- The folders are cut out of `tui-hud.ts` one at a time, each step pinned with
  `tools/pin.mjs` (PROOF-3).
- Bends CODE-10 in one name: the wiring file is `tui-hud.ts`, not `tui_hud.ts`: it is the
  extension's name, as in the `build/tui-hud.js` that Spicetify loads.

## Why
The owner chose TypeScript + esbuild (2026-12-09). The bundle of the unchanged file pinned
byte-identical to the old file in the running Spotify (styles, attributes, variables).

## Result (2026-12-09)
- The single file of 1,856 lines is now 216 lines of wiring. The rest is in
  `core/` (colour, dither, images, layout, palette, sheet) and `sys/` (arrange, breaker,
  dissolve, frames, hover, hud, layout, meters, paint, palette, scan, sheet, shelf),
  each with a contract and tests.
- `tui-hud.ts` is typechecked and in the house style, like the folders.
- The pins showed that the moves did not change what the extension sets in Spotify
  (stylesheets, `data-tui-*`, `--tui-*`, the shelf pictures), in the states pinned.
  Where a step changed something on purpose, its commit says so. Pins do not show how it
  behaves under the mouse: that is covered by tests on fake worlds and a few live checks.
