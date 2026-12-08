// sys/arrange: the only file other folders import (SHAPE-3).
export type {
	t_arrange_rect, t_arrange_seg, t_arrange_handle, t_arrange_box,
	t_arrange_metrics, t_arrange_title, t_arrange_sidebar, t_arrange_drop,
	t_arrange_watch, t_arrange_world, t_arrange_inputs, t_arrange_layout,
	t_arrange,
} from "./arrange.ts";
export { arrange_make } from "./arrange.ts";
export { arrange_browser_world } from "./arrange_browser.ts";
