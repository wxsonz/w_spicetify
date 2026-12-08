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
  `tools/pin.mjs` (PROOF-3). Until `tui-hud.ts` is only wiring, it is not in `tsconfig.json`:
  typing 1,900 lines of DOM code in one go would be a rewrite, not a move.
- Bends TS-8 / CODE-10 for now: the moved code keeps its style; a style-only pass follows.

## Why
The owner chose TypeScript + esbuild (2026-12-09). The bundle of the unchanged file pinned
byte-identical to the old file in the running Spotify (styles, attributes, variables).
