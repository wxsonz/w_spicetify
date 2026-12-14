// sys/palette: the only file other folders import (SHAPE-3).
export type { t_palette_world } from "./palette.ts";
export {
	palette_make, palette_browser_world, PALETTE_POLL_MS, PALETTE_HURRY_MS,
	PALETTE_HURRY_POLLS,
} from "./palette.ts";
