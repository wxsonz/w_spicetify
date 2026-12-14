// sys/palette: poll huewire's theme (served by the HUD server at /theme) and
// set the six ANSI accents as --tui-<accent> properties on the page; when
// huewire recolours the page, say so and ask for the theme at once.
import type { t_breaker, t_handle } from "../breaker/index.ts";
import { palette_from_theme } from "../../core/palette/index.ts";
import type { t_palette } from "../../core/palette/index.ts";

type t_style_target =
{
	setProperty: (name: string, value: string) => void;
	removeProperty: (name: string) => unknown;
};

export type t_palette_world =
{
	fetch_text: (url: string) => Promise<string>;
	is_dark: () => boolean;
	style: t_style_target;
	watch_base: (fn: () => void) => () => void;
};

type t_palette_poller =
{
	poll: () => Promise<void>;
	start: () => void;
	dispose: () => void;
};

export const PALETTE_POLL_MS = 3000;
// after a recolour of the page: how often the theme is asked for, and how
// many times (10 s: huewire writes its scheme after its last target is done)
export const PALETTE_HURRY_MS = 250;
export const PALETTE_HURRY_POLLS = 40;

// the properties it owns (what dispose takes off), in the order they are set
const ACCENTS: readonly (keyof t_palette)[] = Object.freeze(
	["red", "green", "yellow", "blue", "magenta", "cyan"]);

export function palette_make(breaker: t_breaker, world: t_palette_world,
	theme_url: string, on_base: () => void): t_palette_poller
{
	let theme_text = "";
	let tick: t_handle | null = null;
	// the fast poll after a recolour, and the watch of the page's colours
	let hurry: t_handle | null = null;
	let unwatch: (() => void) | null = null;
	let disposed = false;

	const calm = (): void =>
	{
		if (hurry !== null)
			breaker.cancel(hurry);
		hurry = null;
	};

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
			calm();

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

	// huewire recoloured the page: its scheme (our accents) follows, later
	const recoloured = (): void =>
	{
		/* 1. the wiring repaints what was drawn from the old colours */
		on_base();
		/* 2. the theme is asked for now and often, until it changes */
		calm();
		let left = PALETTE_HURRY_POLLS;

		void poll();
		hurry = breaker.every("theme-hurry", () =>
		{
			if (--left <= 0)
				calm();
			void poll();
		}, PALETTE_HURRY_MS, 20);
	};

	const start = (): void =>
	{
		void poll();
		tick = breaker.every("theme", () => void poll(), PALETTE_POLL_MS, 20);
		unwatch = world.watch_base(breaker.guard("theme-base", recoloured));
	};

	const dispose = (): void =>
	{
		disposed = true;
		if (tick !== null)
			breaker.cancel(tick);
		tick = null;
		calm();
		unwatch?.();
		unwatch = null;
		for (const name of ACCENTS)
			world.style.removeProperty(`--tui-${name}`);
	};

	return { poll, start, dispose };
}

// the real world: the page's fetch, colour scheme and root style
export function palette_browser_world(): t_palette_world
{
	const style = document.documentElement.style;
	// huewire's recolour: the --spice-* properties on the root, as one text
	const base = (): string =>
	{
		let text = "";

		for (let i = 0; i < style.length; i++)
		{
			const name = style.item(i);

			if (name.startsWith("--spice-"))
				text += `${name}:${style.getPropertyValue(name)};`;
		}
		return text;
	};

	return {
		fetch_text: async (url) =>
			(await fetch(url, { cache: "no-store" })).text(),
		is_dark: () => matchMedia("(prefers-color-scheme: dark)").matches,
		style,
		watch_base: (fn) =>
		{
			let last = base();
			// (our own --tui-* writes land here too: only a new text is news)
			const mo = new MutationObserver(() =>
			{
				const now = base();

				if (now === last)
					return;
				last = now;
				fn();
			});

			mo.observe(document.documentElement,
				{ attributes: true, attributeFilter: ["style"] });
			return () => mo.disconnect();
		},
	};
}
