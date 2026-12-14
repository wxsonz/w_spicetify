// sys/quiet: the pointer's passing over Home's shortcut tiles kept from
// Spotify's own hover handlers, which draw the whole of Home again at each
// tile (decisions/007). What the tiles show on hover is CSS and stays.
import type { t_breaker } from "../breaker/index.ts";

// the two elements a hover event is about; nothing on them is read here
export type t_quiet_ends =
{
	// the event's target
	at: unknown;
	// where the pointer came from, or went to
	other: unknown;
};

export type t_quiet_world =
{
	// where the page's events are heard before Spotify hears them
	target: EventTarget;
	ends: (e: Event) => t_quiet_ends;
	is_tile: (node: unknown) => boolean;
	// an event of the same kind on `at`, with no other end
	resend: (e: Event, at: unknown) => void;
};

type t_quiet = { dispose: () => void };

// React works out its enter and leave handlers from these four
const HOVERS = ["mouseover", "mouseout", "pointerover", "pointerout"];
// the section of Home that holds the tiles is found by one of them
const HOME_SECTION = "[data-testid=\"home-page\"] section";
const TILE_MARK = "[data-testid=\"shortcut-background\"]";

export function quiet_make(breaker: t_breaker, world: t_quiet_world)
	: t_quiet
{
	let is_on = true;

	const hear = (e: Event): void =>
	{
		if (!is_on)
			return;
		const { at, other } = world.ends(e);
		const is_at_tile = world.is_tile(at);

		if (!is_at_tile && !world.is_tile(other))
			return;
		e.stopImmediatePropagation();
		// the grid's edge seen from outside: left for nowhere, or come
		// back from nowhere
		if (!is_at_tile)
			world.resend(e, at);
	};

	for (const type of HOVERS)
		breaker.on(world.target, type, hear, true);
	return {
		dispose: () =>
		{
			is_on = false;
		},
	};
}

export function quiet_browser_world(): t_quiet_world
{
	const is_tile = (node: unknown): boolean =>
	{
		if (!(node instanceof Element))
			return false;
		const section = node.closest(HOME_SECTION);

		return section !== null && section.querySelector(TILE_MARK) !== null;
	};
	const resend = (e: Event, at: unknown): void =>
	{
		if (!(at instanceof Element) || !(e instanceof MouseEvent))
			return;
		const init: PointerEventInit =
		{
			bubbles: true, cancelable: true, composed: true, view: window,
			relatedTarget: null,
			clientX: e.clientX, clientY: e.clientY,
			screenX: e.screenX, screenY: e.screenY,
			button: e.button, buttons: e.buttons,
			ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey,
			metaKey: e.metaKey,
		};

		if (e instanceof PointerEvent)
		{
			at.dispatchEvent(new PointerEvent(e.type, { ...init,
				pointerId: e.pointerId, pointerType: e.pointerType,
				isPrimary: e.isPrimary }));
		}
		else
			at.dispatchEvent(new MouseEvent(e.type, init));
	};

	return {
		target: window,
		ends: (e) => ({
			at: e.target,
			other: e instanceof MouseEvent ? e.relatedTarget : null,
		}),
		is_tile,
		resend,
	};
}
