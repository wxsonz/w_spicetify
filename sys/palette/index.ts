// sys/palette: the only file other folders import (SHAPE-3).
export type {
	t_style_target, t_palette_world, t_palette_poller,
} from "./palette.ts";
export {
	palette_make, palette_browser_world, PALETTE_POLL_MS,
} from "./palette.ts";
