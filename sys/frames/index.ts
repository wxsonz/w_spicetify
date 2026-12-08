// sys/frames: the only file other folders import (SHAPE-3).
export type {
	t_frames_box, t_frames_host, t_frames_pane, t_frames_tinted,
	t_frames_main, t_frames_bar, t_frames_title, t_frames_watch,
	t_frames_world, t_frames_inputs, t_frames,
} from "./frames.ts";
export { frames_make, frames_browser_world } from "./frames.ts";
