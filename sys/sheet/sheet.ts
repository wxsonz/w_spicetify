// sys/sheet: the shell of core/sheet: measures each icon glyph, reads the
// saved HUD and player sizes, and owns the main stylesheet element.
import {
	sheet_css, sheet_glyphs, sheet_glyph_key,
} from "../../core/sheet/index.ts";
import type { t_breaker } from "../breaker/index.ts";

export type t_sheet_world =
{
	measure: (codepoint: number, size_px: number) => string;
	load_size: (name: "h" | "w" | "pw") => string | null;
	add_style: (text: string) => () => void;
};

export type t_sheet_opts =
	{ id: string; dot_px: number; dissolve_ms: number };

export type t_sheet = { dispose: () => void };

export function sheet_make(breaker: t_breaker, world: t_sheet_world,
	opts: t_sheet_opts): t_sheet
{
	// checked where it comes in (CODE-6)
	const size = (name: "h" | "w" | "pw", fallback: number): number =>
	{
		const px = Number(world.load_size(name));
		if (Number.isFinite(px) && px > 0)
			return px;
		return fallback;
	};
	const shifts = new Map(sheet_glyphs().map((g) =>
		[sheet_glyph_key(g.codepoint, g.size_px),
			world.measure(g.codepoint, g.size_px)]));
	const remove = world.add_style(sheet_css({
		...opts,
		hud_h_px: size("h", 200),
		hud_w_px: size("w", 420),
		player_w_px: size("pw", 380),
		shifts,
	}));

	return { dispose: remove };
}

// px: what the model below misses (measured on screen, see the pixel checks)
const LINE_FIX = 0.55;
// = --tui-icon (the stylesheet is not in yet when the glyphs are measured)
const ICON_FONT = "\"JetBrainsMono Nerd Font\", \"JetBrainsMono NF\", "
	+ "\"Symbols Nerd Font\", \"JetBrainsMono Nerd Font Mono\", "
	+ "\"JetBrainsMono NFM\", \"JetBrains Mono\", ui-monospace, monospace";

// The Nerd Font's glyphs are not centred in their advance box or in the line
// box (their ink hangs right / sits high), so each icon is shifted by what its
// own ink says: horizontally ink centre vs advance centre, vertically ink
// centre vs the middle of the line box (line-height 1, ascent / descent rounded
// the way layout does). Measured with canvas at 16x
function sheet_measure(codepoint: number, size_px: number): string
{
	const K = 16;
	try
	{
		const ctx = document.createElement("canvas").getContext("2d")!;
		const ch = String.fromCodePoint(codepoint);
		ctx.font = `400 ${size_px}px ${ICON_FONT}`;
		const m0 = ctx.measureText(ch);
		const ascent = Math.round(m0.fontBoundingBoxAscent);
		const descent = Math.round(m0.fontBoundingBoxDescent);
		ctx.font = `400 ${size_px * K}px ${ICON_FONT}`;
		const m = ctx.measureText(ch);
		if (!(m.actualBoundingBoxRight + m.actualBoundingBoxLeft > 0))
			return "0 0";
		const ink_x = (m.actualBoundingBoxRight - m.actualBoundingBoxLeft)
			/ 2 / K;
		const base = (size_px - (ascent + descent)) / 2 + ascent;
		const ink_y = base
			+ (m.actualBoundingBoxDescent - m.actualBoundingBoxAscent) / 2 / K;
		const x = +(m0.width / 2 - ink_x).toFixed(2);
		const y = +(size_px / 2 - ink_y + LINE_FIX).toFixed(2);
		return `${x}px ${y}px`;
	}
	catch
	{
		return "0 0"; // keep no shift
	}
}

export function sheet_browser_world(owner_id: string): t_sheet_world
{
	return {
		measure: sheet_measure,
		load_size: (name) => localStorage.getItem(`${owner_id}:${name}`),
		add_style: (text) =>
		{
			const style = document.createElement("style");
			style.id = `${owner_id}-css`;
			style.textContent = text;
			document.head.appendChild(style);
			return () => style.remove();
		},
	};
}
