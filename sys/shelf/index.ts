// sys/shelf: the only file other folders import (SHAPE-3).
export type {
	t_shelf_img, t_shelf_list, t_shelf_filter, t_shelf_lib, t_shelf_bar,
	t_shelf_world, t_shelf,
} from "./shelf.ts";
export { shelf_make, shelf_browser_world } from "./shelf.ts";
