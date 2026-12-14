# CONTRACT: sys/shelf/

## Job
Show the library lying in a row as a scaled shelf: its scale, its covers sharp at that
scale, and the header bar (filter field, sort key) standing in for Spotify's.

## Owns
Per value (no module state): the list last scaled, each shelf picture's own `srcset` /
`sizes` (Spotify's, as last seen), the pending look for Spotify's filter and the `missed`
count. On the page: `--tui-shelf-k` on the list, `srcset` / `sizes` / `data-tui-src` /
`data-tui-own-set` on shelf pictures, the bar (`.tui-libbar`), and on the box of Spotify's
rows the top it reports (decisions/004), `data-tui-stood` and `data-tui-wake`.

## Publishes (only through `index.ts`)
- `t_shelf_img`: a shelf `<img>`: `dataset`, `isConnected`, `getAttribute`,
  `setAttribute`, `removeAttribute`.
- `t_shelf_world`: `lib()` (or `null`), `bar`, `scroll_target`, `clear_scales()`
  (every `--tui-shelf-k` on the page), `clear_stood()` (every rows' box reports its
  own top again, and is awake), `on_scrolled()` (the shelf scrolled).
  - `lib()`, the library pane: `is_row()`, `is_mini()`, `list()`, `has_head()`,
    `mount_bar()` (our bar at the end of its header), `filter()` (Spotify's filter
    input: `value()`, `type(text)` as a user edit), `open_search()` (presses Spotify's
    "Search in Your Library"; `false` when it is not there), `sort()` (`{ label,
    click }`), `minimize()` (Spotify's "Minimize Your Library", when it is there).
  - `list()`, the library's list: `height_px()`, `scale()` / `set_scale(v)`
    (`--tui-shelf-k`; `""` takes it off), `images()`, `contains(target)`, `rows()`.
  - `rows()`, the box of Spotify's virtual rows (or `null`): `left()`, `scroller()` (`{ left, top }`): where
    they are on the screen; `stood()`, `stand(top)` (its top is `top()` from now on); `set_waking(on)`.
  - `bar`, our bar: `field` (a `value` and its events), `sort_key` (its events),
    `set_sort_label(text)`, `is_typing()`, `focus()`, `remove()`.
- `shelf_make(breaker, world) -> { sync, missed, dispose }`; `missed()` counts texts
  Spotify never got.
- `shelf_browser_world(host, on_scrolled) -> t_shelf_world`: the real one; `host()` is
  the library's pane.

## Uses
- `sys/breaker` (`on`, `later`, `cancel`, `next_frame`), `core/images` (`images_big_src`), through their `index.ts`.
- From the wiring: the library's pane (layout's `host_of("lib")`), what to do when the shelf scrolls (arrange's `soon`).
  Read only: layout's `data-tui-orient` / `data-tui-mini` on the pane, and `sys/strip`'s `data-tui-strip` (no shelf then).

## Behaviours (one test each)
- **B1** `sync` on a row shelf gives a picture of a known thumbnail size `srcset` =
  its 640 px file and `sizes` = round(60 × k) px; an unknown one gets no `srcset`, and
  one with a `srcset` of its own keeps it and gets only `sizes`.
- **B2** A recycled picture (new `src`) loses our `srcset` when the new one is unknown,
  and never one that is not ours.
- **B3** `dispose` gives each picture back exactly its own `srcset` / `sizes` (absent
  stays absent), drops our `data-tui-*` marks, the scales and the bar.
- **B4** A picture no longer on the page is forgotten: `dispose` leaves it alone.
- **B5** k is 0 (no scale, no pictures touched) unless the library is a row; mini:
  max(1, height / 72); else max(1.7, height / 90); written with 3 decimals.
- **B6** The bar is on the page only for a row, non-mini library with a header; it
  shows the sort button's label up to the first comma, or "sort".
- **B7** In a row, `sync` presses "Minimize Your Library" (bar or not); in a column not.
- **B8** The field follows Spotify's filter value, except while being typed in.
- **B9** Typing in the field types into Spotify's filter; Escape empties a non-empty
  field and the filter, and stops there.
- **B10** The sort key clicks Spotify's sort button.
- **B11** A scroll inside the scaled list calls `on_scrolled`; any other does not, nor one
  in a list that is no longer scaled.
- **B12** Text typed while Spotify's filter is not on the page opens Spotify's search
  once, and when the input appears gets the field's text of that moment; our field keeps
  the focus it had, and is not overwritten meanwhile (B8). Emptying opens nothing.
- **B13** No search button, or no input within 1 s (10 looks, 100 ms apart): nothing is
  typed and `missed` goes up by one; the next text tries again.
- **B14** `dispose` ends a wait.
- **B15** When the library stops being a row, `sync` gives its pictures back as `dispose` does (B3, B4):
  one keeping our `srcset` would show that file for whatever its row holds next.
- **B16** A `srcset` Spotify writes on a picture we touched (its row recycled) is from
  then on the one given back, never the first one seen.
- **B17** On a row shelf, `sync` makes the rows' box report the top it would have standing upright: scroller
  top + (its left - scroller left) / k, at each ask with the k of then. One that does already is left alone.
- **B18** A box newly stood is woken: `data-tui-wake` until the second frame after.
- **B19** When the library stops being a row, and on `dispose`, `clear_stood` runs.

## Rules here
- Spotify's DOM is React's: only our bar is added; its nodes are tagged, never moved (the rows' box: 004).

## Done when
- `node --test "tests/sys/shelf/*.test.ts"` and `make check` pass.
