// sys/dissolve: play the dither dissolve on an element by putting the
// classes that run the animation on it, and always take them off again.
import type { t_breaker } from "../breaker/index.ts";

export type t_dissolve_el =
{
	classList: {
		add: (...names: string[]) => void;
		remove: (...names: string[]) => void;
	};
};

export type t_dissolve_world =
{
	reduced_motion: () => boolean;
	restart: (el: t_dissolve_el) => void;
};

export type t_dissolve_dir = "in" | "out";

export type t_dissolve_opts = { extra?: string[]; after?: () => void };

export type t_dissolver =
{
	play: (el: t_dissolve_el | null | undefined, dir: t_dissolve_dir,
		opts?: t_dissolve_opts) => void;
	end: (el: t_dissolve_el) => void;
	dispose: () => void;
};

export const DISSOLVE_MARGIN_MS = 20;

type t_playing = { t: number; cls: string[] };

export function dissolve_make(breaker: t_breaker, world: t_dissolve_world,
	duration_ms: number): t_dissolver
{
	const live = new Map<t_dissolve_el, t_playing>();

	const end = (el: t_dissolve_el): void =>
	{
		const st = live.get(el);
		if (!st)
			return;
		breaker.cancel(st.t);
		el.classList.remove(...st.cls);
		live.delete(el);
	};

	const play = (el: t_dissolve_el | null | undefined, dir: t_dissolve_dir,
		opts: t_dissolve_opts = {}): void =>
	{
		if (!el)
			return;
		end(el);
		if (world.reduced_motion())
		{
			opts.after?.();
			return;
		}
		world.restart(el);
		const first = dir === "in" ? "tui-in" : "tui-out";
		const cls = [first, ...(opts.extra ?? [])];
		el.classList.add(...cls);
		const t = breaker.later("dissolve-end", () =>
		{
			end(el);
			opts.after?.();
		}, duration_ms + DISSOLVE_MARGIN_MS);
		live.set(el, { cls, t });
	};

	const dispose = (): void =>
	{
		for (const el of [...live.keys()])
			end(el);
	};

	return { play, end, dispose };
}

// the real world: the page's motion preference, and a reflow
export function dissolve_browser_world(): t_dissolve_world
{
	const reduced = matchMedia("(prefers-reduced-motion: reduce)");

	return {
		reduced_motion: () => reduced.matches,
		restart: (el) =>
		{
			const element: unknown = el;
			void (element as HTMLElement).offsetWidth;
		},
	};
}
