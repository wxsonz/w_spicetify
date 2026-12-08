// core/layout: the only file other folders import (SHAPE-3).
export type { t_leaf, t_tree, t_box, t_rect, t_track, t_sizes, t_edge, t_compiled, t_takeover } from "./layout.ts";
export {
	AREA, LEAVES, NUM, LAYOUT_DEFAULT,
	layout_is_leaf, layout_valid, layout_prune, layout_map_leaves, layout_moved,
	layout_compile, layout_grid_area, layout_takeover,
} from "./layout.ts";
