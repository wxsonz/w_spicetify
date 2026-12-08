// core/sheet icons: which Nerd Font glyph replaces which of Spotify's icons,
// as a table (FLOW-4), and the stylesheet rules made from it.
const NOW = '[data-testid="now-playing-bar"]';

export type t_sheet_icon = readonly [
	selector: string, codepoint: number, size_px: number, extra_css?: string,
];

export const SHEET_ICONS: readonly t_sheet_icon[] = [
	[/* css */ `[data-testid="control-button-skip-back"]`, 0xF04AE, 20],
	[/* css */ `[data-testid="control-button-skip-forward"]`, 0xF04AD, 20],
	[/* css */ `[data-encore-id="buttonPrimary"][aria-label^="Pause"] > span`, 0xF03E4, 20],
	[/* css */ `[data-encore-id="buttonPrimary"]:not([aria-label^="Pause"]) > span`, 0xF040A, 20],
	[/* css */ `button[aria-label*="Shuffle"]`, 0xF049D, 18],
	[/* css */ `button[aria-label^="Disable Shuffle"], button[aria-label*="Smart Shuffle"]`, 0xF049D, 18],
	[/* css */ `[data-testid="control-button-repeat"]`, 0xF0456, 18],
	[/* css */ `[data-testid="control-button-repeat"][aria-checked="true"]`, 0xF0456, 18],
	[/* css */ `[data-testid="control-button-repeat"][aria-checked="mixed"]`, 0xF0458, 18],
	[/* css */ `[data-testid="lyrics-button"]`, 0xF0370, 18],
	[/* css */ `[data-testid="control-button-queue"]`, 0xF0CB8, 18],
	[/* css */ `${NOW} button[aria-label^="Connect to a device"]`, 0xF0D38, 18],
	[/* css */ `[data-testid="volume-bar-toggle-mute-button"]`, 0xF057E, 18],
	[/* css */ `[data-testid="volume-bar-toggle-mute-button"][aria-label="Unmute"]`, 0xF0581, 18],
	[/* css */ `[data-testid="pip-toggle-button"]`, 0xF0E57, 18],
	[/* css */ `[data-testid="fullscreen-mode-button"]`, 0xF0293, 18],
	[/* css */ `button[aria-label="Add to Liked Songs"], button[aria-label="Save to Your Library"], button[aria-label="Add to playlist"][aria-checked="false"]`, 0xF0419, 18],
	[/* css */ `button[aria-label="Add to playlist"][aria-checked="true"], button[aria-label="Remove from Your Library"]`, 0xF05E0, 18,
		"color: var(--tui-hot) !important;"],
	[/* css */ `button[aria-label^="Hide in this"]`, 0xF0377, 18],
	[/* css */ `button[aria-label="Download"]`, 0xF0CDC, 18],
	[/* css */ `button[aria-label^="Remove download"]`, 0xF0CDB, 18,
		"color: var(--tui-hot) !important;"],
	[/* css */ `button[aria-label^="More options"], button[aria-label="More"]`, 0xF01D8, 18],
	[/* css */ `button[aria-label="Copy link to Song"]`, 0xF0339, 18],
	[/* css */ `button[aria-label="Expand Now Playing view"]`, 0xF0616, 18],
	[/* css */ `button[aria-label="Hide Now Playing view"]`, 0xF10AB, 18],
	[/* css */ `#global-nav-bar button[aria-label="Go back"]`, 0xF0141, 22],
	[/* css */ `#global-nav-bar button[aria-label="Go forward"]`, 0xF0142, 22],
	[/* css */ `#global-nav-bar button[aria-label="Home"]`, 0xF06A1, 22],
	[/* css */ `#global-nav-bar button[aria-label="Browse"]`, 0xF018C, 20],
	[/* css */ `#global-nav-bar button[aria-label="What's New"]`, 0xF009C, 20],
	[/* css */ `#global-nav-bar button[aria-label="Listening activity"]`, 0xF000F, 20],
	[/* css */ `#global-nav-bar button[aria-label="Clear search field"]`, 0xF0156, 18],
	[/* css */ `#global-nav-bar form > div:first-child[class*="icon__icon"]`, 0xF0349, 20],
	[/* css */ `#Desktop_LeftSidebar_Id button[aria-label="Open Your Library"], #Desktop_LeftSidebar_Id button[aria-label="Collapse Your Library"]`, 0xF1A22, 22],
	[/* css */ `#Desktop_LeftSidebar_Id button[aria-label="Create"]`, 0xF0415, 20],
	[/* css */ `button[aria-label="audio-hud"]`, 0xF147D, 18],
];

// the action row's big play / pause: the same glyphs drawn at 30 px
export const PAUSE_BIG = { codepoint: 0xF03E4, size_px: 30 };
export const PLAY_BIG = { codepoint: 0xF040A, size_px: 30 };

export function sheet_glyph_key(codepoint: number, size_px: number): string
{
	return `${codepoint}|${size_px}`;
}

// every glyph the sheet draws, once each: what the shell has to measure
export function sheet_glyphs(): { codepoint: number; size_px: number }[]
{
	const seen = new Map<string, { codepoint: number; size_px: number }>();

	for (const [, codepoint, size_px] of SHEET_ICONS)
		seen.set(sheet_glyph_key(codepoint, size_px), { codepoint, size_px });
	for (const glyph of [PAUSE_BIG, PLAY_BIG])
		seen.set(sheet_glyph_key(glyph.codepoint, glyph.size_px), { ...glyph });
	return [...seen.values()];
}

// a selector list split at its top-level commas (not those inside `:not(…)`)
export function split_selectors(list: string): string[]
{
	return list.split(/,\s*(?![^()]*\))/);
}

// the rules of every icon; `shift_of` gives a glyph's measured centring shift
export function icon_rules(
	shift_of: (codepoint: number, size_px: number) => string): string
{
	return SHEET_ICONS.map(([selector, codepoint, size_px, extra = ""]) =>
	{
		const sels = split_selectors(selector);
		const shift = shift_of(codepoint, size_px);
		let gap = "";

		/* 1. hide Spotify's own icon */
		// (Spotify's buttons keep a flex gap for the hidden icon's empty
		// wrapper: it would push the glyph off-centre)
		// (the like key also gets a lottie layer, a div in the icon wrapper,
		// while it animates: it would play beside our glyph)
		const under = sels.map((s) =>
			/* css */ `${s} svg, ${s} [class*="button__icon-wrapper"] > div`);
		const hide =
			/* css */ `${under.join(",")} { display: none !important; }\n`;
		/* 2. close the gap, except where the glyph goes on a span */
		if (!/>\s*span$/.test(selector))
			gap = /* css */ `${sels.join(",")} { column-gap: 0 !important; }\n`;
		/* 3. draw the glyph */
		// (transform: Spotify's "on" dot under shuffle / repeat is this
		// ::before, centred by translate(-50%))
		const at = sels.map((s) => `${s}::before`).join(",");
		const draw = /* css */ `${at} { content: "\\${codepoint.toString(16)}" !important; position: static !important;
        display: inline-block !important; font: 400 ${size_px}px/1 var(--tui-icon) !important; width: auto !important; height: auto !important;
        border: 0 !important; background: none !important; inset: auto !important; border-radius: 0 !important;
        transform: none !important; translate: ${shift}; ${extra} }`;
		return hide + gap + draw;
	}).join("\n");
}
