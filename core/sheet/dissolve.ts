// core/sheet dissolve: the keyframes by which what appears or vanishes goes
// through the dither, 16 Bayer steps, not a fade; and who plays them.
import { dither_css } from "../dither/index.ts";

// popups dissolve in by CSS alone: an animation runs when the element is
// inserted (or shown), never on a re-render
const POPUPS =
	/* css */ `#context-menu, [role="menu"], .main-contextMenu-menu, [role="tooltip"], #search-dropdown, [role="dialog"]`;

// from..to, both included, counting up or down
function levels(from: number, to: number): number[]
{
	return Array.from({ length: Math.abs(to - from) + 1 },
		(_, i) => from + Math.sign(to - from) * i);
}

// one keyframe per level (sixteenths of the dots shown), held until the next
function frames(dot_px: number, steps: number[]): string
{
	return steps.map((k, i) =>
	{
		const at = +(i * 100 / steps.length).toFixed(3);
		let mask = "none";

		if (k < 16)
			mask = dither_css(k / 16, "#000", dot_px);
		return /* css */ `${at}% { -webkit-mask-image: ${mask}; mask-image: ${mask}; animation-timing-function: steps(1, end); }`;
	}).join("\n");
}

export function dissolve_rules(dot_px: number, dissolve_ms: number): string
{
	const none = dither_css(0, "#000", dot_px);

	return /* css */ `
:root { --tui-dis: ${dissolve_ms}ms; }
/* Spotify's own slides (View Transitions: the expanded now-playing view, the full library) are switched off: what
   appears or vanishes dissolves instead (frameAll dissolves the view and what it uncovers). Not our own: the panes
   gliding to a new arrangement (data-tui-glide, sys/layout) */
html:not([data-tui-glide])::view-transition-group(*), html:not([data-tui-glide])::view-transition-image-pair(*),
html:not([data-tui-glide])::view-transition-old(*), html:not([data-tui-glide])::view-transition-new(*) { animation: none !important; }
@keyframes tui-dissolve-in { ${frames(dot_px, levels(1, 16))}\n100% { -webkit-mask-image: none; mask-image: none; } }
@keyframes tui-dissolve-out { ${frames(dot_px, levels(15, 0))}\n100% { -webkit-mask-image: ${none}; mask-image: ${none}; } }
@media (prefers-reduced-motion: no-preference) {
  .tui-in, ${POPUPS} { animation: tui-dissolve-in var(--tui-dis) linear backwards !important;
    -webkit-mask-size: 100% 100%; mask-size: 100% 100%; -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat; }
  .tui-out { animation: tui-dissolve-out var(--tui-dis) linear forwards !important;
    -webkit-mask-size: 100% 100%; mask-size: 100% 100%; -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat; }
  /* sticky header: the band keeps its colour and the title stays up while it dissolves out */
  #main-view .main-topBar-background.tui-leaving { background-color: var(--tui-bar-c) !important; }
  [data-testid="topbar-content"].tui-out > * { visibility: visible !important; opacity: 1 !important; }
}
`;
}
