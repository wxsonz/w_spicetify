// shared/window.d.ts: what tui-hud.ts keeps on the page's window, so a reload
// can remove the previous instance and a debugger can read its counters.

type t_tui_stats =
{
	// sys/paint
	fast: number;
	full: number;
	ramp: number;
	// sys/frames
	bar: number;
	tintScans: number;
	// sys/hover, once it has read Spotify's sheets
	hoverRules?: number;
	kills?: number;
};

interface Window
{
	__tuiHud?: {
		show: (on: boolean) => void;
		stats: t_tui_stats;
		dispose: () => void;
	};
}
