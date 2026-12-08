# CONTRACT: sys/hover/

## Job
Make Spotify's hover reveals dissolve: read its hover rules from its own stylesheets,
keep those that really reveal something hidden, and write one sheet that plays the
dither dissolve as they show and hide. Also: hover highlights in one colour, and no hover
motion (scale / rotate bumps off).

## Owns
Per value (no module state): the candidates (`cands`: one per host + target, with its
probe state `"" | "yes" | "no"`), the bump selectors to switch off (`kills`), the sheets
already read, the probe clock and dirt flag, the last sheet written (key), the hover
host selector, the hovered chain, and the hosts dissolving out (`leaving`).

## Publishes (only through `index.ts`)
- `t_hover_el`: what it touches on an element: `isConnected`, `parentElement`,
  `closest(selector)`, `contains(other)`, `setAttribute`, `removeAttribute`.
- `t_hover_decl`: a rule's declarations: `getPropertyValue(p)` and `opacity`,
  `visibility`, `display`, `width`, `maxWidth`, `transform`, `scale`, `rotate`.
- `t_hover_rule`: `{ kind: "style", selector, style }` or `{ kind: "group", skip, rules() }`
  (`skip`: its media / supports condition fails, or it is a container rule).
- `t_hover_sheet`: `{ key, owned, rules() }`: `key` is the sheet's identity, `owned` is
  one of ours, `rules()` throws when it cannot be read (cross-origin) and may be `null`.
- `t_hover_world`: `sheets()`, `supports(selector)`, `query(selector)` (may throw),
  `hidden_now(el, kinds)`, `now_ms()`, `reduced_motion()`, `write_css(text)`,
  `watch_head(fn)` (calls `fn(foreign_sheet_added)` once per change of the page head;
  returns the undo), `is_sheet_link(target)`, `event_el(event)`, `doc`, `root`,
  `clear_marks()` (take `data-tui-leave` off everything), `stop()` (the sheet off the
  page), `report_stats(rules, kills)`.
- `t_hover`: `{ probe_soon, navigated, dispose }`.
- `hover_make(breaker, world, duration_ms) -> t_hover`: reads the sheets 300 ms later
  and writes the sheet at once (highlights and bump kills only, until then).
  - `probe_soon()`: probe the candidates again soon (300 ms), when the page changed or
    the last probe is more than 1500 ms old.
  - `navigated()`: a navigation: candidates found not hidden are probed again, the probe
    is due, and `probe_soon` runs 900 ms later (FLOW-2: what the history listener did
    to this folder's state by hand).
  - `dispose()`: hosts dissolving out are let go, every `data-tui-leave` comes off, the
    sheet comes off, the head is no longer watched.
- `hover_browser_world(owner_id, report_stats) -> t_hover_world`: the real one (it puts
  the sheet `#<owner_id>-dis` in the page head when made; the counters are the wiring's).
- `HOVER_HL_HOSTS`, `HOVER_HAND`: the highlight hosts, and the reveals the sheet walk
  cannot see (data, FLOW-4).

## Uses
- `sys/breaker` (`later`, `cancel`, `guard`, `on`, `is_dead`), through its `index.ts`.

## Behaviours (one test each)
- **B1** When a hover rule reveals a target (opacity ≥ 0.99, visible, displayed, or a
  width) and the target is hidden at rest, then the sheet plays `tui-dissolve-in` on it
  as it shows, and holds it (its declarations copied, no pointer events) with
  `tui-dissolve-out` while its host has `data-tui-leave`; a target not hidden at rest, or
  not on the page, adds nothing.
- **B2** A pseudo-class in mid-compound (`.row:hover:not(.x) .btn`) belongs to the host
  (`.row:not(.x)`); rules with another state in the rest (`:active`, `:focus`, …), with
  `::` or `:has(`, on scrollbars or progress bars, or not supported, add nothing.
- **B3** A hover rule that only scales or rotates is switched off (with the fixed bump
  list); highlights get the selection colour on every highlight host.
- **B4** A target inside another target of the same host is masked with the outer one
  only (no animation on its own).
- **B5** Sheets: ours are skipped, unreadable ones are skipped for good, each readable one
  is read once; skipped groups are not entered; the hand-written reveals are added.
- **B6** Probing: decided candidates stay decided until `navigated` (which reopens the
  "no"s); `probe_soon` waits 300 ms and runs only when due (dirty, or 1500 ms since).
- **B7** Leaving a host marks it `data-tui-leave` for `duration_ms + 20`, then unmarks
  it; coming back first unmarks it at once; with reduced motion, nothing is marked. A
  pointer event whose target is not an element changes nothing.
- **B8** `dispose` unmarks every host, clears all marks, takes the sheet off and stops
  watching the head (the breaker's own dispose removes the pointer listeners).
- **B9** A new foreign sheet in the head (or a `<link>` loading) reads the sheets again
  400 ms later; each change of the head counts against the breaker as one call.

## Rules here
- Spotify's hashed class names are read live from its sheets, never stored in code;
  the selectors in `HOVER_HL_HOSTS` / `HOVER_HAND` are its stable ones (as before).

## Done when
- `node --test "tests/sys/hover/*.test.ts"` and `make check` pass.
