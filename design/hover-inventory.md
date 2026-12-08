# Spotify 1.3.8 hover (and state) animation inventory

Captured 2026-11-20 from the live client (38 stylesheets, 0 cross-origin skips), read-only. The raw data was
`hover-inventory.json` (every hover-ish rule with props, @media/@layer context, sheet, and live match info; plus all
keyframes and animation rules). It was a dump of Spotify's own stylesheets, so it was removed on 2026-12-09; it is in
this repo's history at `c386feb`.

## Counts

Rules containing a hover-like pseudo, excluding the theme's own 23 (`tui-hud-css`): 1040 selector entries from 777 rules
(`:hover`, `:focus-within`, `:focus-visible`, `:active`). `:hover` entries only, by effect class (class is guessed from declared props):

| class | `:hover` entries | with a live element now | of which use hashed classes only |
|---|---|---|---|
| REVEAL (opacity/visibility/display/width/pointer-events) | 142 | 20 | 112 |
| HIGHLIGHT (bg/box-shadow/border/fill) | 217 | 15 | 160 |
| TEXT (color/underline) | 169 | 20 | 114 |
| OTHER (transform/scale/translate) | 35 | 5 | 31 |
| none (cursor, vars, transition only) | 34 | 5 | 17 |

Other triggers: `:focus-within` 122, `:focus-visible` 187, `:active` 110 (mostly mirrors of the hover rule, e.g. `.x:is(:hover,:focus-within) .y {opacity:1}`).
JS hover flags exist only in Encore (`[data-hovered]`, `.e-101040-nav-pill-list-item__link--hover`, `.e-101040-legacy-box--hover-custom`),
all set by react-aria and mirror `:hover`; no site-wide JS hover class.

Only about 45% of hover rules have no hashed class. Hashed ones (20 chars, e.g. `.T2XRKvkWneSSMSOCEo40`) change every Spotify build, so rules for
home shortcuts, library rows, search cards, NPV, etc. are listed by chunk/page below and need a runtime approach (see end).
Many chunks are loaded but have no matching element on the current page (n=0), so the live handle is only known where noted.

Common pattern: Spotify hides with `opacity:0` (sometimes + `transform: translateY(...)`, `pointer-events:none`, `width:0`) in the base rule, and the
hover rule sets `opacity:1; transform: translateY(0); pointer-events:auto`. Transitions are usually on the base rule (`transition: opacity .2s...`), hover rule only
flips values. So elements really do pop (or fade linearly, if a transition exists); computed-style probing confirmed `opacity:0` for the live hosts below.

## 1. REVEAL (the important ones)

Computed state at rest on the current page is shown in "rest". Hover host = element whose `:hover` triggers; target = element that appears.

### 1.1 Track rows (album / playlist / liked songs / search lists / queue use the same row)

Host: `.main-trackList-trackListRow` (stable, `role=presentation`, inside `[role=row]`). Stable.

| target (stable selector, relative to host) | rest | on hover | notes |
|---|---|---|---|
| `.main-trackList-rowImagePlayButton` (`button[aria-label^="Play "]`, in `.main-trackList-rowMarker`) | opacity 0, pointer-events none | opacity 1, pointer-events auto, `position:absolute` | host `:not(.main-trackList-disabled)` |
| `.main-trackList-number` (index number, `span[data-encore-id=text]`) | visible | `display:none` | swap with play button; also hides `.main-trackList-icon`, `.main-trackList-playingIcon`, `[data-playing-indicator]` (equalizer) |
| `.main-trackList-curationButton` (`button[aria-label="Add to Liked Songs"]`, in `.main-trackList-rowSectionEnd`) | opacity 0 | opacity 1 | liked tracks (`aria-checked=true`) are always visible (theme already special-cases with `:not([aria-checked=true])`) |
| `.main-trackList-rowMoreButton` (`button[aria-label^="More options for"]`) | opacity 0 | opacity 1 | |
| `.main-trackList-rowHeartButton`, `.main-trackList-rowFeedbackButton`, `.previewPlayOverlay` | opacity 0 | opacity 1 | variants on other pages; none currently live |
| row itself: bg `rgba(var(--spice-rgb-text),.1)` | HIGHLIGHT | | selected row: `.main-trackList-selected:hover` bg .3 |
| `.main-trackList-rowSectionVariable`, `.rowSectionEnd`, `.rowSubTitle a`, `.rowMoreButton` color -> `--spice-text` | TEXT | | text brighten, do not dither |

Existing theme code (`tui-hud.js`) already dissolves rowImagePlayButton and `rowSectionEnd button:not([aria-checked=true])` through `[data-tui-leave]`.

### 1.2 Track list header
- Host `.main-trackList-trackListContainer:has(.main-trackList-trackListHeader:hover)`; target `button[aria-label="Change visible columns"]` (rest opacity 0 -> 1).
- Host `.main-trackList-trackListHeader:hover` -> `.main-trackList-rowSeperator` (`div[role=separator][aria-label="Resize columns"]`) background appears (HIGHLIGHT).
- `.main-trackList-trackListHeaderRow .main-trackList-sortable:hover` color (TEXT).

### 1.3 Cards (home shelves, search, artist discography, ...)
- Host `.main-card-cardContainer` / `.main-card-card` (`[data-encore-id="card"]`), target `.main-card-PlayButtonContainer` (inside `.main-card-imageContainer`).
  Rest: opacity 0 (+ translateY(8px)); hover: opacity 1, translateY(0), pointer-events auto, position absolute. 9 live. Already handled by theme.
- Card bg `.main-card-card:hover {background-color}` (HIGHLIGHT), `.main-card-cardLink`, `.main-card-cardTitleLink` underline off.
- Video/podcast cards: `[data-video-preview-card]:hover` reveals overlay (hashed child, opacity), `.previewPlayOverlay` (chunk 4308/search/home).
- `._cardWrapper_16wgz_1`/`._card_16wgz_1` (Tuna/home "card" component, `4308.css`, class suffix hashes look build-stable): hover reveals `._tertiary-visibility-buttons_16wgz_29 button` (opacity), `._videoLayoutButtons_16wgz_87` (opacity + translateY), `::after` overlay opacity 0->1, image `scale(1.1)`.
  `._card-container_lx1hg_1:hover ._tertiary-footer-visibility-buttons_lx1hg_28` opacity 1.
  These 2 families use readable module names (`_name_hash_n`): selector proposal `[class*="_tertiary-visibility-buttons_"] button`, `[class*="_videoLayoutButtons_"]`.

### 1.4 Home shortcuts grid (the green play circle on the 2x4 shortcut tiles)
- Host `.view-homeShortcutsGrid-shortcut`; targets `.view-homeShortcutsGrid-PlayButtonContainer` (opacity 0 -> 1, pointer-events auto, position relative) and `.view-homeShortcutsGrid-playButton` (opacity 0 -> 1). Stable. Not on page now.

### 1.5 Player bar progress bar
Host `.playback-progressbar-isInteractive .progress-bar:hover` (`[data-testid="progress-bar"]`, 2 live: bottom bar + NPV).
- `[data-testid="progress-bar-handle"]` (`.progress-bar__slider`): `display:none` -> `display:flex` (knob appears).
- `.x-progressBar-progressFillColor`: `visibility:hidden` -> `visible`.
- `.x-progressBar-fillColor`: background -> `--is-active-fg-color` (green). (HIGHLIGHT; 8824.css)
- `.progress-bar:hover .# {opacity:1; transform:scaleY(1.5)}` hashed variant (cinema/NPV).
These are display/visibility flips: a dissolve must use animation, not transition. The bar itself is a thin styled bar; dithering the handle only is the sensible target.

### 1.6 Layout and panel chrome
- `.LayoutResizer__resize-bar:hover` (`div.LayoutResizer__resize-bar.LayoutResizer__inline-end`, 2 live): opacity 0 -> 1 (the grab line between panes). Stable.
- `.Root__right-sidebar-peek...:hover` / `.Root__right-sidebar-overlayWrapper`: hashed host with `translate(0)` slide-in (OTHER) and `.Root__right-sidebar-fauxMainViewEnd {visibility:visible}`.
- OverlayScrollbars (`.os-scrollbar`, `.os-scrollbar-track:hover`, `.os-scrollbar-handle:hover`, `.os-scrollbar-vertical:hover .os-scrollbar-handle {width}`): 8 live; scrollbar parts are `visibility:hidden` / opacity 0 at rest and `.os-scrollbar-auto-hide` toggles classes in JS (`os-theme-spotify-*`). Handle widen on hover. Should be left alone or handled with the JS-class path; it is not a hover reveal.

### 1.7 Now-playing panel (right sidebar `.Root__right-sidebar-peekContent`, `[data-npv-root]`, `.NowPlayingView`)
Stable hosts: `[data-npv-root]` (hover on panel), `.NowPlayingView`, `.Root__right-sidebar-peekContent`.
- `[data-npv-root]:hover button[aria-label="Copy link to Song"]` (live): opacity 0 -> 1, width 0 -> 24px, margin-inline-start 0 -> 12px (REVEAL + layout). Same rule family reveals the header buttons (`more ...`, expand, dock) in other builds: hashed children, opacity 0 + `translate`.
- `[data-npv-root]:is(:hover, :focus-within)` -> header icon cluster `opacity:1; transform: translate(0)` and `pointer-events:auto` (hashed, `dwp-panel-section.css`, 20 rules).
- `.NowPlayingView:hover .#` (hashed) opacity 1 + translate/width: panel header actions, "more" on credits.
- `[data-feedback-curated]`: `.NowPlayingView:hover [data-feedback-curated]`, `[data-npv-root]:hover ... [data-feedback-curated]` opacity 1 (the save/like in panel header; attribute is stable).
- List rows inside panel sections (credits, queue, "about the artist"): host `div[role=group][data-encore-id="listRow"]`, target the trailing `button[aria-label="More"]` inside `.e-101040-legacy-list-row__slot` (rest opacity 0 -> 1, live 1). Text underline on `listRowTitle` for links in the row (TEXT).
- `div[role=button]` in `.e-101040-legacy-list-row__header-side-flex:hover` opacity 0 -> 1 (the "Show all"/chevron on section headers, live 1).
- `[data-canvas-surface]:hover .# {opacity:0}` canvas video overlay fades (inverse reveal).

### 1.8 Search box
- `form[role=search][data-encore-id=formInputIcon]`: hovering host reveals the clear/browse affordance `div` sibling after `input:placeholder-shown` (opacity 0 -> 1); input `box-shadow` ring (HIGHLIGHT) and `button[aria-label=Search]` color -> `--spice-text` (TEXT).

### 1.9 Library sidebar (`[data-testid="rootlist"]`/YourLibraryX, chunk `xpui-routes-your-library-x.css`, 28 rules)
- `.YourLibraryX:hover` (host = whole library panel, stable-ish) -> two hashed children `opacity:1; transform: translate(0)` and `translate(0) scale(1)` (collapse chevron, "Show more"/resize affordances; slide in from the edge).
- `button[aria-label="Open Your Library"]:hover` -> inner `span` opacity 0 -> 1 (tooltip-like label, live 1).
- `button[aria-label="Create"]:hover` bg + icon color (HIGHLIGHT/TEXT, live).
- Library row/grid items (hashed, in this chunk and snapshot): hover shows play button (opacity 0 -> 1, `translate`), `scale(1.05) rotate(5deg)` on cover art (OTHER, `.#:hover .# {scale(1.05) rotate(5deg)}` appears in YourLibrary and promptedPlaylists).
  Library rows are `[role=row]`/`li` with `data-encore-id=listRow` in list view and `[role=gridcell]` cards in grid view; the play overlay is the only reveal. Needs JS marking.

### 1.10 Watch-feed / video entity buttons
- `button[data-testid="watch-feed-entity-button"]` (e.g. aria-label "Explore ..." in the action bar `[data-testid="action-bar-row-actions"]`): `:hover .encore-over-media-set` opacity 0 -> 1 (stable child class `encore-over-media-set`). 3 sheets (album, artist, 5980).

### 1.11 Hashed REVEAL rules without a live match (by chunk)
`xpui-snapshot.css` 42, `dwp-panel-section.css` 20, `4308.css` 8, `search.css` 8, `your-library-x.css` 8, `promptedPlaylists.css` 5, `tuna.css` 4,
`dwp-now-playing-bar.css` 3, `home-ads-container.css` 2, `root-dialogs.css` 2, `5980.css` 2, `8824.css` 2, `collection-songs/album/artist/playlist/5781` 1-2 each. Full selectors are in the JSON (`hoverRules[]` with `effect` containing `REVEAL`, `hashedClasses:true`).
Examples (class tokens abbreviated): `.A:hover .B {opacity:1; pointer-events:auto; position:absolute}` appears 8 times (play overlays on search result cards / artist / playlist covers);
`.A:hover > * {opacity:1}` (opacity .7 at rest, pill "show all" rows); `.A:hover::after {opacity:0}` (gradient scrim fading out on hover); `[data-video-container]:hover .B {opacity:1}` (video controls, 4 rules, `data-video-container` stable);
`[data-entity-row]:hover .B {opacity:1}` (entity rows in search, `data-entity-row` stable); `.A:hover {opacity:.85}` (button dims, not a reveal).

## 2. HIGHLIGHT (background/outline change)

| component | host = target | stable selector | change |
|---|---|---|---|
| Top bar buttons (Home, user widget, Search btn) | button | `button[data-encore-id=buttonTertiary]` etc, `[data-testid="user-widget-link"]`, `button[aria-label="Home"]` | bg `--background-elevated-highlight`, color `--spice-text` |
| Library Create / collapse buttons | button | `button[aria-label="Create"]` | bg |
| Encore legacy button primary (play/pause `[data-testid=control-button-playpause]`, big green buttons) | `.e-101040-legacy-button-primary:hover .e-101040-button-primary__inner` | same | inner bg -> `--background-highlight` (12 live) |
| Encore buttons: `.e-101040-button--primary/--secondary/--secondary-bordered/--tertiary/--floating-background:hover` | button | `[data-encore-id="button"]`, `[data-encore-id=buttonPrimary/buttonSecondary/buttonTertiary]` | bg/border/color |
| Encore list row | `.e-101040-list-row--interactive:hover` | `[data-encore-id=listRow]` (role=group) | bg `--list-row-hover-bg` |
| Encore box / card / table rows | `.e-101040-legacy-box--interactive:hover::after`, `.e-101040-table-row--hoverable:hover` | `[data-encore-id=card]`, `[data-encore-id=table-row]`-like | `::after` overlay bg |
| Chips | `.e-101040-legacy-chip:hover > .e-101040-legacy-chip__inner`, `.e-101040-chip-clear` | `[data-encore-id=chip]` | inner bg |
| Form fields | `.e-101040-form-control:hover`, `.e-101040-field-chrome(-tinted):hover`, checkbox/radio indicators | `[data-encore-id=formInput]`, `input` | ring colour / bg |
| Context menu items | `.main-contextMenu-menuItemButton:hover` | `#context-menu [role=menuitem]` (menu is `[role=menu]`/`.main-contextMenu-menu`) | bg `rgba(text,.1)`, color |
| Dropdown links / popovers | `.e-101040-dropdown-link:hover`, `.e-101040-pagination-dropdown-link`, `.e-101040-popover-navigation-link` | `[role=menuitem]`, `a` in dropdown | bg + color |
| Track row, header separators | see 1.1, 1.2 | | |
| Language / dialog options | `[data-testid="language-option-*"]:hover` (74 live) and `section[role=dialog] a:hover` (184 live) | `[role=dialog] ...` | bg `rgba(text,.1)` |
| Scrollbar track/handle | `.os-scrollbar-track:hover`, `.os-scrollbar-handle:hover` | | colour |
| Social/footer links (logged-out/masthead pages: `.social-link-button`, `.premium-link`, `.bottom-button`) | | | bg |

Hashed HIGHLIGHT with no live match: 160 (library rows `[role=row]:hover` bg, search "top result" card bg, home shortcut tile bg, `.A:hover {background-color: var(--background-elevated-highlight)}` family, chips row, queue rows). Same pattern: bg to `rgba(var(--spice-rgb-text), x)` / `--background-*highlight`.

## 3. TEXT (do not dither; list only)
`a:not([data-encore-id]):hover` underline (232 live: track artist/album links, panel links), `.main-trackInfo-artists a:hover` color, now-playing bar byline `a:hover`, `p[data-encore-id=listRowTitle] ...:hover` underline off (46),
`listRowSubtitle a:hover` color, `.e-101040-text-link[href]:hover` underline, `.e-101040-link--*`, `.e-101040-button-tertiary--text-subdued:hover` color (49 live), nav links (`.nav-link`, `.profile-button`), `button[data-testid=lyrics-button]:hover` color, sort headers.
Underline toggling cannot be dissolve-masked cleanly (it is text); leave instant or fade colour only.

## 4. OTHER (transforms)
- `.e-101040-legacy-button:hover {transform: scale(var(--encore-button-hover-scale))}` (67 live: every Encore tertiary/primary button). Also `:active` scale down.
- Entity header cover `button[aria-label="View album artwork"].main-entityHeader-imageContainer:hover {scale(1.02)}` (live; repeated in 5 chunks).
- Cards: image `scale(1.04/1.1)` in snapshot/4308; `.A:hover .B {scale(1.05) rotate(5deg)}` (library/prompted-playlist art); video-layout cards translateY.
- Right sidebar / library slide-ins (see 1.6, 1.9). Chip input icon `scale(1.17)`.
Theme probably wants these disabled or left alone (scale is not a dissolve).

## 5. Non-hover animations

Walked all `@keyframes` (135) and all rules that set `animation` (148). Almost all are shipped, hashed, and apply when a class or element is inserted (animation starts on insertion, so a theme can override cheaply).
At capture time only one animation was running: `jrzbeNd3...` (0 -> 1 opacity fade-in, 0.2-0.5s) on the 20 cover `img` thumbnails.

| trigger | element (handle) | what it does | proposal |
|---|---|---|---|
| Like/save click (green check "burst") | See 5.1 | scale pulse and/or ring, 0.25-0.5s | hide the extra element, let theme glyph change instantly (or dissolve the glyph) |
| Cover art loads | `img` with class `L6IwYS...` (hashed) in cards/list rows/now-playing | opacity 0 -> 1, 0.2-0.5s (`yGD7ZApAcjDh`, `R5VxkHuCbmvu`, `jrzbeNd3...`) | replace with dissolve or leave |
| Context menu, dropdown, tooltip, dialog appear | `#context-menu`, `[role=menu]`, `.main-contextMenu-menu`, `[role=tooltip]`, `#search-dropdown`, `[role=dialog]` | Spotify: `translateY(10-20px)` + fade 0.15-0.4s (`e9MkAFJ...`, `fnuPV_...`, `c6nUvOt...`, `dSRjp9x...`/`QzMj6u3...` for `[open]` dialogs/backdrop); also Encore `.e-101040-backdrop[data-entering]` fade, `.menu-panel` slide-in-right/out | already overridden by theme `tui-dissolve-in` rule (it targets exactly these); make sure the Spotify keyframes are suppressed (`animation` shorthand is replaced, fine) |
| Tooltip | `._tooltip-animation_igq95_1` (stable-ish module class) | fade 0.2s after 0.2s delay | dissolve (add to theme list) |
| Toast / feedback | `[role=status]` is an empty visually-hidden live region (`div.e-101040-visually-hidden > div[role=status]`); the toast itself is a hashed element created on demand (animation `MFDAsmY8ah8Q`: opacity 0 -> 1, `translate(40px) scale(.8)`, 0.5s; 'oK_O79...' fade out 0.22s) | slide/scale in from the right | dissolve in/out, no slide |
| Shuffle/repeat/like state changes | `button[data-testid=control-button-repeat][aria-checked]`, shuffle `button[aria-label*=Shuffle]`, `[data-active=true]` lyrics/queue | no animation, instant colour change (theme sets accent) | nothing |
| "Now playing" equalizer | `[data-playing-indicator]`, `.main-trackList-playingIcon` / hashed `.EkRSpveMVr0PkI4aKjMg` dots (`LehB7cgdH8yV`: 1.32s scale 1->1.3 infinite, fill text colour) ; row bars `scaleY` keyframes (`M9o7Ay6u`, `M6laDlKZ`, `UPlcJsiJ`, `axsIMDoA`, 0.8s) in the now-playing-bar/playlist-row chunk | looping | leave alone (theme may already replace) |
| Loading | `.e-101040-progress-circle__indeterminate` (stroke dash), `.e-101040-progress-dots__dot`, skeleton shimmer `.A::after` (2s infinite gradient, ~20 classes), `.CLGWXcBT...::after` shimmer 1.2s | looping | leave alone (or hide shimmer) |
| Page / route transitions | `::view-transition-*`, `:root[data-transition=...]` (cinema-npv, right-sidebar-open, cinema-expanded-panel, sponsored-playlist) | View Transitions API crossfades with `animation:none` or auto durations | leave; they are layout transitions |
| Cinema/NPV canvas enter | `.iFWFqm...`, `.ibw5iBr...`, `.VJee4V...`, `.yJ61ea...` (1ms duration; actual duration set via custom property) | translate/scale/fade for NPV cinema mode | leave |
| Studio-mark / marquee title scroll | `mATz4OjN...` (translateY steps, 20s infinite), `wHjIYUM8.../h7JEjnxi...` | title ticker, scale-in | leave |
| Home/search entrance | `TIJ43U1Z..`, `Mm6z1aFT..`, `uQfIq0_t...` (4308.css: translateY 8-20px + fade, 0.36s) | shelf/card entrance | dissolve in if desired, else leave |
| Chips/tabs selection | `HSfIXIsuj4Jt` (`.yppiCd4J5oZzmncksrhi`: bg `--background-elevated-highlight`, border-radius 28px, scale .8->1 + opacity, 0.3s) applied when a chip/pill gets selected | selection pill pop | dissolve (class is JS-applied on the chip inner) |
| Button press | `.e-101040-legacy-button:active {scale}` | instant | handled with HIGHLIGHT/OTHER above |
| Progress knob/fill | no keyframes (see 1.5) | | |

### 5.1 The green "check burst" on like/save

Static findings only (the animated element is not in the DOM while idle and I may not click):

1. The theme's rule `${sel} svg {display:none}` covers only SVGs inside the button (`span.e-101040-button__icon-wrapper > svg[data-encore-id=icon]`). So the visible burst is NOT in the button; it is an element appended/portalled elsewhere or applied as a class on a wrapper.
2. In the now-playing widget the button's wrapper is `div` (hashed) containing ONLY the button: `[data-testid="now-playing-widget-v2"] > ... > div > button[aria-label="Add to playlist"][aria-checked]`. In the track row it is `.main-trackList-rowSectionEnd > button[aria-label="Add to Liked Songs"]`; in the action bar `[data-testid="action-bar-row-actions"] > button[aria-label="Save to Your Library"]`.
   Spotify toggles `aria-label`/`aria-checked` on the same button element ("Add to playlist" aria-checked true = saved; "Add to Liked Songs" -> "Remove from Liked Songs"/"Remove from Your Library" depending on surface). The theme glyph rule keys off these.
3. Keyframes that fit a check/heart pop (JS-applied classes, absent when idle):
   - `.JIWJGMwMylKNzUwr03XQ`: `animation: .25s ease admDobbD3RIAwVLirDuZ` (`scale(0) -> scale(1.5)`), `filter: drop-shadow(0 0 3px rgba(text,.25))`, `transform: scale(1.5)` end state. Best candidate for the "burst" (grows to 1.5x and stays; sits as an added element).
   - `.PmcfhgkgHEKZfnaKwaTS`: `animation: .5s ease-out PmcfhgkgHEKZfnaKwaTS` (`scale 1 -> 1.1 -> 1`). The class name equals the keyframe name, a bounce applied to the button/icon on state change.
   - `tqevvz5J...`/`HCNd68NX...`/`tWubVmqo...` are NPV cinema, not related.
   Class names change every build; the signature (keyframes whose first frame is `scale(0)` ending `1.5`, name resolved at runtime) is stable enough.
4. Not found as `canvas`, `lottie-player`, `[class*=lottie]` or `[class*=animation]` in the page (0 matches); no checkmark `svg` outside buttons in the idle DOM; the only `[role=status]` is empty.

How to pin it down without guessing (needs one real like click, by the user or a test agent): install a one-shot observer, click, read its output:
```js
// before click
window.__burst=[];new MutationObserver(m=>m.forEach(r=>[...r.addedNodes].forEach(n=>n.nodeType==1&&__burst.push(n.outerHTML.slice(0,300)+' <= '+(r.target.getAttribute&&r.target.getAttribute('data-testid')||r.target.className)))))
 .observe(document.body,{childList:true,subtree:true});
// after click (within 1s)
document.getAnimations().map(a=>({n:a.animationName,t:a.effect.target.outerHTML.slice(0,200),p:a.effect.target.parentElement.className}))
```
Because the animation starts on insertion, a theme CSS defence that does not require knowing the node is:
- Hide any non-button svg/img next to the like button inside the same container: `:is([data-testid="now-playing-widget-v2"],[data-testid="now-playing-bar"],[data-testid="action-bar-row"],.main-trackList-rowSectionEnd,[data-encore-id=listRow]) :not(button):not(.e-101040-button__icon-wrapper) > svg { display:none !important }` (verify nothing legit uses a bare svg there; the theme already draws its own icons from font glyphs and replaces the equalizer).
- Or at runtime: a MutationObserver in the theme that, for each added node, checks `getAnimations({subtree:true})` for animation names whose keyframes match `scale(0)->scale(1.5)` and removes/marks `data-tui-kill`.
- Static fallback: add to theme CSS a rule killing the two candidate animations by keyframe name read at runtime (`@keyframes` names can be discovered from `document.styleSheets` and the class names that reference them, giving `.X { animation: none !important; filter:none }`).

## 6. Recommendation: generic mechanism

Use a hybrid, driven by Spotify's own stylesheets, not a hand list:

1. At load (and when a lazy chunk sheet appears: `new MutationObserver` on `document.head` for `<link>/<style>`), walk `document.styleSheets` once (recursing @layer/@media/@supports; try/catch cross-origin) and for every selector containing `:hover`/`:focus-within`
   whose declarations set `opacity`, `visibility`, `display`, `pointer-events:auto`, `width/max-width`, or `transform/translate/scale`: derive `host = selector prefix up to the pseudo compound` and `target = full selector with the pseudo stripped`.
   Verified feasible: ~140 reveal rules, 777 hover rules total, all in same-origin sheets (0 skips). Verify the target is a reveal by checking the base rule (`opacity:0`, `visibility:hidden`, `display:none`, `translate`) via one `getComputedStyle` probe when the element exists; ignore dimming reveals (`opacity:.85`).
2. Build one injected `<style>` that re-targets those rules: for REVEAL targets generate `host:hover target { animation: tui-dissolve-in ...; }` and the out-phase via the theme's existing `[data-tui-leave]` JS marking, as `tui-hud.js` already does for card play buttons and track-row keys. Selectors are Spotify's own (hashed too), regenerated each build, so no hashed names ever land in the repo. This works for the 112 hashed REVEAL rules and chunk-loaded pages automatically.
3. Use delegated listeners, not per-element: one `pointerover`/`pointerout` on `document` with `closest()` against a prebuilt union selector of hosts, only to set `data-tui-leave` for out-animations on a few ms timer. Cost is O(1) per event; cheap. Avoid `mousemove`.
4. For `display:none` <-> `flex` reveals (progress handle, `.main-trackList-number`) transitions do not run; in-animation works because display change restarts the animation; out-animation needs the leave marker or must be skipped (just let it pop out).
5. Keep a small hand list (stable selectors above) as a safety net for cases the rule walker cannot see: `:has(...:hover)` hosts (track-list header), `[data-npv-root]:is(:hover,:focus-within)`, `.os-*` scrollbars (JS classes), Encore `[data-hovered]` rules, and for `aria-checked`/state animations (section 5).

Caveats:
- Always-visible elements: a hover rule often only re-states `opacity:1` for an already visible target (liked heart `aria-checked=true`, selected row, `:is(:hover,:focus-within)` also matches focus). Probe the target's computed opacity/visibility/display at rest; only dissolve when it is hidden at rest (`opacity 0`, `visibility hidden`, `display none`). Exclude `aria-checked="true"`/`.main-trackList-selected`.
- Text must not be dithered: do not mask text nodes' parents for TEXT rules (links, row title colours); `listRowTitle` underline and colour changes are left instant. A mask on a button containing only an icon is fine; masking the whole row or card hides the text with it.
- Transform-based reveals (`translateY(8px)` at rest) will visibly slide while dissolving; override the base `transform:none` for tui targets so the dissolve is pure.
- `mask-image` and `filter`/`transform` on the same element can create stacking contexts and clip focus rings or `position:absolute` children (play overlays); apply on the target, not the host.
- OverlayScrollbars, the progress-bar handle, library `.YourLibraryX:hover` slide-ins and equalizer/spinners: separate handling or leave alone.
- `@media (pointer: fine)` wraps 13 hover rules (card/play overlays): the walker must not drop `@media` contexts silently; evaluate with `matchMedia` or keep them (desktop client is always `pointer:fine`).
- Re-run the walker when Spotify updates (hashes change); persist nothing. `prefers-reduced-motion` blocks 2 rules; ignore.
- Performance: hundreds of `:hover` selectors are already evaluated by the browser; adding one animation rule per reveal target adds no per-frame JS. Avoid MutationObserver over the whole body with deep `getAnimations({subtree:true})` on every mutation; scope it to the like-button containers or debounce.
