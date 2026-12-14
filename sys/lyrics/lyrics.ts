// sys/lyrics: the lyrics of Spotify's expanded now-playing view kept on the
// line being sung. Spotify centres that line for the size the view had then
// and stops following in another one; its own Sync centres it again
// (CONTRACT.md says why).
import type { t_breaker } from "../breaker/index.ts";

// the view's element: nothing on it is read here
export type t_lyrics_el = object;

export type t_lyrics_world =
{
	watch_size: (el: t_lyrics_el, fn: () => void) => () => void;
	sync: () => void;
};

export type t_lyrics =
{
	follow: (view: t_lyrics_el | null) => void;
	dispose: () => void;
};

export function lyrics_make(breaker: t_breaker, world: t_lyrics_world)
	: t_lyrics
{
	let watched: t_lyrics_el | null = null;
	let unwatch: (() => void) | null = null;

	const follow = (view: t_lyrics_el | null): void =>
	{
		if (view === watched)
			return;
		unwatch?.();
		unwatch = null;
		watched = view;
		if (view)
		{
			unwatch = world.watch_size(view,
				breaker.guard("lyrics-size", world.sync));
		}
	};

	return { follow, dispose: () => follow(null) };
}

// the real world: the view's box, and Spotify's Sync key (in the page only
// while the view shows lyrics)
export function lyrics_browser_world(): t_lyrics_world
{
	return {
		watch_size: (el, fn) =>
		{
			const observer = new ResizeObserver(fn);

			observer.observe(el as Element);
			return () => observer.disconnect();
		},
		sync: () =>
		{
			document.querySelector<HTMLElement>(
				".over-cinema-scroll button")?.click();
		},
	};
}
