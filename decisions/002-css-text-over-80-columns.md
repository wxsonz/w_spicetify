# 002 CSS text may run past 80 columns

Status: accepted (the owner left it to the overseer, 2026-12-09)
Date: 2026-12-09

## Context
The stylesheet moved to `core/sheet` as template literals. Most of its lines are longer
than 80 columns and are indented with spaces or not at all; wrapping or re-indenting them
changes the bytes Spotify gets, so the move could no longer be pinned (PROOF-3).

## Choice
In a template literal marked `/* css */`, `tools/check/style.py` does not count the
literal's text towards 80 columns, nor require tabs on lines that start inside it. Code
inside `${…}` and around the literal is checked as before. Bends CODE-10.

## Why
The other way (CSS in `.css` files with a build step that both esbuild and `node --test`
understand) adds moving parts and still needs the inputs spliced in (CODE-1, SHAPE-6).
