# Controls & states: cover-meets-TUI

Preview: `controls.html` (left = plain bg, right = dithered colour header band, every piece repeated on both). Forced states in the HTML use `.is-hover .is-press .on .dis`; in the theme map them to `:hover :active [aria-checked/pressed=true] [disabled]`.

## Core vocabulary (small, shared with type.html)

| class | what | notes |
|---|---|---|
| `.tag` | inverse-video box: `background:var(--c, accent)`, `color:--on-accent`, bold, UPPERCASE, `padding:0 1ch`, 18px line | colour via `.t-acc .t-red .t-yel .t-blu .t-mag .t-cya .t-dim` (sets `--c`; bright ANSI 9/11/12/13/14 and --dim) |
| `.num` | heavy numeral in its own box: same as tag, weight 800, no uppercase | "01"; may be scaled (26px in section headers) |
| `.stk` | two tags stacked, second offset `margin-left:2ch; margin-top:-3px` | the "Release / Radar" overlap |
| `.key` | keycap: 1px `--line` border, 3px bottom edge (the `▄` lip), solid `--bg` | states: hover = fg border + accent glyph; press = lip collapses + 2px down + sel bg; `.on` = accent fill; `.dis` = dashed + muted |
| `.key.play` | bigger (34px, 7ch) accent-filled cap | hover fg-fill, press dim-fill |
| dither | `--m1..--m15` mask images (Bayer 8x8, 2px cells, k/16 coverage) used as `mask-image` on a coloured layer | `.fade` strips build the header band; `.dz` layer builds hover dissolves |

Rules held everywhere: square corners, no shadow/gradient/translucency, "offset echo" = a second 1px box behind (never a shadow), every control has a solid bg so it survives the dithered band, disabled = dashed outline + `--muted`, pressed = lose the bottom lip and shift down 2px, hover = invert to accent (loud) or border brightens (quiet).

## Components

1. **Transport keys** (recommended A). Keycaps with the lip read as real keys; play is the one filled accent cap, like the "Daily Mix" tag. States: rest, hover, pressed, on (shuffle/repeat-all = accent fill, play swaps to pause glyph), repeat-one (U+F0458 glyph, same fill), disabled. B = wide `PLAY`/`PAUSE` tag; C = play cap with offset echo box. Restyles `[data-testid="control-button-shuffle"]`, `-skip-back`, `[data-testid="control-button-playpause"]`, `-skip-forward`, `[data-testid="control-button-repeat"]` (`aria-checked` true/mixed drives on / repeat-one).
2. **Secondary buttons** (recommended B). Outlined uppercase tag with lip; hover inverts to accent; pressed dims and drops; "Following" = sel bg + accent border + check; primary = solid accent, `Start a Jam` = magenta solid. A = current brackets (kept as reference), C = offset echo that slides out on hover. Restyles `[data-encore-id="buttonSecondary"]` (and `buttonPrimary` for solid).
3. **Filter chips** (recommended A). Boxed rest, selected = inverse accent bold, hover = fg border. B bare words + underline cap, C solid dim blocks. Restyles `[data-encore-id="chip"]` (selected via `aria-pressed`/`aria-checked`/`.selected` equivalent).
4. **Toggle & checkbox** (recommended A). Toggle is a 9ch box with a 3ch knob block; off = knob left + `OFF`, on = whole track fills accent with knob right + `ON`; checkbox is a 22px square, checked = accent fill with check glyph (U+F012C), mixed = minus. B = literal `[x]`/`(●)` text brackets for lists. Restyles settings `input[type="checkbox"]` / `[role="switch"]` / `label.encore-...-toggle`.
5. **Progress & volume** (recommended A). Block meter `█▌░` between `▕ ▏` caps with `2:08` / `4:28`; hover turns fill accent and head to full `█`; scrub shows `▒` ghost up to the cursor and an inverse `[3:12]` tag with `▾`. Volume is 10 cells, speaker glyph, number right; muted shows glyph + `0` dimmed. Variants: B half-height `▄` track, C thin `━●─`, D dithered edge `█▓▒░`. Restyles `[data-testid="progress-bar"]` (+ `[data-testid="playback-position"]`/`-duration"]` for times) and `[data-testid="volume-bar"]`. Spotify's bar is a div slider: render fill via a repeating-glyph pseudo-element or the existing `tui-hud` approach, not literal text.
6. **Context menu & tooltip** (recommended A / A). Boxed menu with `--fg` border, glyph column, right hint (`q`, `▸` submenu), dashed separator, destructive row in ANSI 9 that inverts to red fill on hover, disabled muted, hover row = full-width inverse accent. B adds a `.tag` header. Tooltip A = inverse (fg bg) box with `▾` notch; B outlined with key hint; C accent with echo. Restyles `#context-menu` / `[role="menu"]` + `[role="menuitem"]`, and `[role="tooltip"]` (the notch is the arrow element).
7. **Search prompt** (recommended A). 32px box, magnifier glyph, muted placeholder; hover = fg border; focus = accent border with thick bottom lip and block cursor `█`; typed query + cursor; right-side `/` hint becomes `esc`. Dropdown joins the box (accent border, no top), `RECENT` yellow tag + `[clear]`, 3 history rows with `×`, hover row inverse accent. Restyles `#global-nav-bar form[role="search"]` (+ its `input`) and `#search-dropdown` rows.
8. **Hover dissolve** (recommended: accent for rows, wash for cards). 25 / 62 / 100 % frames of the Bayer mask (`--m4`, `--m10`, none). Rows A: accent dither; text sits on small `--bg` plates until 100 %, where the row becomes pure inverse video and the index turns into `▶`. Rows B (quiet): `--line` dither resolving to `--sel`, accent title at the end. Cards: accent dither over the cover plate, tag and numeral stay on top, resolves to an accent plate with a dark play key. Animate by stepping `mask-image` through `--m1..--m15` with `steps()`. Restyles `[data-testid="tracklist-row"]` (use a `::before` layer) and `[data-encore-id="card"]` (layer over `img`'s container).

## Implementation notes
- Dither masks are inline SVG data-URLs (2px cells, 16px tile); colour comes from `background` on the masked layer, so tokens re-theme without regenerating.
- The header band is 10 stacked 16px strips (`--m15 … --m1`) of one saturated colour; in the theme, put it behind the page header with `background: var(--band)` and the same masks.
- Hover/pressed pairs assume `transition: none` (or `steps()`); no easing.
