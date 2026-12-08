// core/palette: huewire's theme JSON (as the audio-hud server serves it at
// /theme) -> the six ANSI accent colours the stylesheet uses.

export type t_palette =
{
	red: string;
	green: string;
	yellow: string;
	blue: string;
	magenta: string;
	cyan: string;
};

type t_obj = Record<string, unknown>;

// each accent's index in the 16-colour ANSI list (its bright half is +8)
const ACCENTS: readonly (readonly [keyof t_palette, number])[] = Object.freeze(
	[["red", 1], ["green", 2], ["yellow", 3], ["blue", 4], ["magenta", 5],
		["cyan", 6]] as const);

function palette_json(text: string): unknown
{
	try
	{
		return JSON.parse(text);
	}
	catch
	{
		return null;
	}
}

function palette_field(x: unknown, key: string): unknown
{
	if (x === null || typeof x !== "object")
		return undefined;
	return (x as t_obj)[key];
}

// the scheme: `single`, else the dark or light one, else the first there is
function palette_scheme(schemes: unknown, is_dark: boolean): unknown
{
	const by_mode = palette_field(schemes, is_dark ? "dark" : "light");
	const first = Object.values(schemes as object)[0];
	return palette_field(schemes, "single") ?? by_mode ?? first;
}

export function palette_from_theme(text: string, is_dark: boolean)
	: t_palette | null
{
	/* 1. the theme's schemes, if the text is a theme */
	const json = palette_json(text);
	const schemes = palette_field(palette_field(json, "ghostty"), "schemes");
	if (!schemes)
		return null;

	/* 2. the chosen scheme's 16 ANSI colours (8 at least) */
	const ansi = palette_field(palette_scheme(schemes, is_dark), "ansi");
	if (!Array.isArray(ansi) || ansi.length < 8)
		return null;

	/* 3. each accent: the bright half where the theme has one (it reads
	   better as text on the background), else the normal one */
	const out = {} as t_palette;
	for (const [name, n] of ACCENTS)
		out[name] = String(ansi[n + 8] || ansi[n]);
	return out;
}
