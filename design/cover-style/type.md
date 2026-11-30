# cover-style: type & label pieces

Gallery: `type.html` (each piece on plain bg, left, and on a Bayer-dithered band, right). Recommended = star in the gallery.
Plain text over the band/photo always sits on a plate; solid tags get a 1px bg-coloured outline on the band (hard edge, no shadow).

## Core tag vocabulary (shared with controls.html)
- `.tag` : inline box, 20px tall, `padding:0 1ch`, bold, `--tb` bg (default `--accent`) / `--tf` text (default `--on-accent`). The one inverse-video primitive.
- colour mods set `--tb`: `.y` ansi3 yellow, `.b` ansi4 blue, `.m` ansi5 magenta, `.r` ansi1 red/orange, `.o` ansi6 peach, `.f` fg, `.d` dim, `.k` sel (muted solid, fg text).
- `.ol` outline variant (1px border in `--tb`, bg `--bg`, text in `--tb`); `.up` uppercase; `.sq` 2ch-wide centred square (numbers, E, icons).
- `.num` display numeral: 30px / weight 800 / 36px tall, tight tracking (`--fs-num`); the only size besides page title (`--fs-title` 40px / 800, class `.h1`, `.h1.inv` accent block, `.h1.pl` bg plate).
- `.pt` plate: `background:var(--bg); padding:0 1ch` behind plain text on dither/photos.
- `.stk` two stacked lines, second one offset `3ch` (`.tight` = -1px overlap): the "Release / Radar" device. Split tag = two adjacent `.tag`s (solid + `.ol` or different colour), second `margin-left:-1px` when outline.
- Rule: `.rule` hairline (`--dim` 1px) on an 8px bg plate.

## Components
1. Page title. Restyles `[data-testid="entityTitle"] h1`, `.main-entityHeader-title`, `.main-entityHeader-headerText`. A tag overlapping title top-left; B inverse title block with corner kind tag; **C (rec) two-line stack, plate line + inverse line offset 3ch, tag/meta row below** (closest to ALL NEW / DANCE; works over any art).
2. Section headings. Restyles shelf `section h2` and "Show all". A current bar; **B (rec) tiny dark `MADE FOR` tag over `▌wxz` + `Show all →`** (copies the cover "Made For / wxz"); C full inverse heading + hairline rule (alt for dense pages); D split tag category|name.
3. Overline / kind labels. Restyles `.main-entityHeader-overline`, card sub-labels. **B (rec): kind = solid uppercase tag, colour per kind** (Playlist accent, Album blue, Artist magenta, Single yellow, Podcast peach); "New release from X" = `.ol` NEW tag + dim text + bold name. A plain dim, C outline kept as quiet options.
4. Numbered badges. Restyles `[aria-colindex="1"]` / `.main-trackList-number`, playing-row icon, queue index, card badges. **B (rec) for track lists: 2ch `.sq.k` box per number (`01`), playing row = accent `.sq` with U+F040A play**; **C (rec) for Daily Mix 01-06 and top-track rank: `.tag` label + `.num` numeral in contrasting hues.** A (bare digits) is the low-noise fallback; D `#n` / `▌01` for queue.
5. Pane tabs. Restyles `.tui-frame .t`. **B (rec): inverse number tag + dim label sitting on the border; active pane = accent border + accent number tag, label in fg**; C active title fully inverse, inactive outline; D folder-tab sitting above the border (heaviest).
6. Flags. Restyles `[aria-label="Explicit"]`, `.main-tag-container`, NEW/LIVE/VIDEO badges, now-playing marker, meta counts, duration column. **B (rec): status flags solid (E dim `.sq`, NEW accent, LIVE red with ●, VIDEO blue); counts as split tag (solid number + outline unit); now playing = accent `.tag` with play glyph + `▁▃▅▇▅` bars; duration stays plain dim** (boxed duration only for header meta). A all-solid, C all-outline as alternatives.
7. Text on picture. Restyles `.main-entityHeader-container` text (name, "Verified Artist", monthly listeners), card/cover overlays. **B (rec): kind/verified tag, inverse name block offset 3ch, split listeners tag, all stacked with -1px overlap, corner logo dot**; C cover corners (kind tag top-left, NEW outline top-right, label + `.num` bottom); D album hero with plate title. A (plain plates) is the baseline.

Notes: nothing uses shadow, gradient, radius or alpha. Dither bands are 2px-cell Bayer 8x8 PNG data URLs (`image-rendering:pixelated`) in the gallery only.
