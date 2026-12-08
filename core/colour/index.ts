// core/colour: the only file other folders import (SHAPE-3).
export type { t_rgba, t_ramp } from "./colour.ts";
export {
	colour_parse, colour_over, colour_css, colour_first_gradient,
	colour_gradient_ends, colour_ramp,
} from "./colour.ts";
