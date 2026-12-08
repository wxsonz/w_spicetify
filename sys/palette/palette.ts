// sys/palette: poll huewire's theme (served by the HUD server at /theme) and
// set the six ANSI accents as --tui-<accent> properties on the page.
import type { t_breaker } from "../breaker/index.ts";
import { palette_from_theme } from "../../core/palette/index.ts";
import type { t_palette } from "../../core/palette/index.ts";

export type t_style_target =
{
	setProperty: (name: string, value: string) => void;
	removeProperty: (name: string) => unknown;
};

export type t_palette_world =
{
	fetch_text: (url: string) => Promise<string>;
	is_dark: () => boolean;
	style: t_style_target;
};

export type t_palette_poller =
{
	poll: () => Promise<void>;
	start: () => void;
	dispose: () => void;
};

export const PALETTE_POLL_MS = 3000;

// the properties it owns (what dispose takes off), in the order they are set
const ACCENTS: readonly (keyof t_palette)[] = Object.freeze(
	["red", "green", "yellow", "blue", "magenta", "cyan"]);

export function palette_make(breaker: t_breaker, world: t_palette_world,
	theme_url: string): t_palette_poller
{
	let theme_text = "";
	let tick: number | null = null;
	let disposed = false;

	const poll = async (): Promise<void> =>
	{
		try
		{
			/* 1. the theme, unless it is the one applied last or it lands
			   after dispose */
			const text = await world.fetch_text(theme_url);
			if (disposed || text === theme_text)
				return;
			theme_text = text;

			/* 2. its six accents, for the page's colour scheme */
			const pal = palette_from_theme(text, world.is_dark());
			if (!pal)
				return;
			for (const [name, colour] of Object.entries(pal))
				world.style.setProperty(`--tui-${name}`, colour);
		}
		catch
		{
			/* server down: keep the fallbacks */
		}
	};

	const start = (): void =>
	{
		void poll();
		tick = breaker.every("theme", () => void poll(), PALETTE_POLL_MS, 20);
	};

	const dispose = (): void =>
	{
		disposed = true;
		if (tick !== null)
			breaker.cancel(tick);
		tick = null;
		for (const name of ACCENTS)
			world.style.removeProperty(`--tui-${name}`);
	};

	return { poll, start, dispose };
}

// the real world: the page's fetch, colour scheme and root style
export function palette_browser_world(): t_palette_world
{
	return {
		fetch_text: async (url) =>
			(await fetch(url, { cache: "no-store" })).text(),
		is_dark: () => matchMedia("(prefers-color-scheme: dark)").matches,
		style: document.documentElement.style,
	};
}
