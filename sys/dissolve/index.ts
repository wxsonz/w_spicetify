// sys/dissolve: the only file other folders import (SHAPE-3).
export type {
	t_dissolve_el, t_dissolve_world, t_dissolve_dir, t_dissolve_opts,
	t_dissolver,
} from "./dissolve.ts";
export {
	dissolve_make, dissolve_browser_world, DISSOLVE_MARGIN_MS,
} from "./dissolve.ts";
