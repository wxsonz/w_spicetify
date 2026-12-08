// sys/meters: the two vertical meters of a standing player pane (seek and
// volume), its full-size cover, and the bar's play and volume tags.
import type { t_breaker } from "../breaker/index.ts";

export type t_meters_event =
	"onprogress" | "songchange" | "onvolume" | "onplaypause";

export type t_meters_player =
{
	duration_ms: () => number;
	progress_ms: () => number;
	volume: () => number | null | undefined;
	set_volume: (f: number) => void;
	seek: (ms: number) => void;
	cover_uri: () => string;
	listen: (event: t_meters_event, fn: () => void) => void;
	unlisten: (event: t_meters_event, fn: () => void) => void;
};

export type t_meters_meter =
{
	// where the meter's own pointer and wheel events are heard
	track: EventTarget;
	// the pointer's height down the track: 0 its top, 1 its bottom
	down_at: (client_y: number) => number;
	capture: (pointer_id: number) => void;
	is_connected: () => boolean;
	set_fill: (fraction: string) => void;
	set_top: (text: string) => void;
	set_bottom: (text: string) => void;
	remove: () => void;
};

export type t_meters_host =
{
	is_column: () => boolean;
	append: (a: t_meters_meter, b: t_meters_meter) => void;
	// "" takes it off
	set_cover: (value: string) => void;
};

export type t_meters_bar =
{
	play_label: () => string;
	// null takes the tag off
	set_play: (value: string | null) => void;
	set_volume: (value: string | null) => void;
};

export type t_meters_world =
{
	player: t_meters_player;
	prog: t_meters_meter;
	vol: t_meters_meter;
	host: () => t_meters_host | null;
	bar: () => t_meters_bar | null;
};

export type t_meters =
{
	place: () => void;
	sync_bar: () => void;
	dispose: () => void;
};

const WHEEL_STEP = 0.05;
const BAR_DELAY_MS = 50;

const clamp01 = (f: number): number => Math.max(0, Math.min(1, f));

// copied from the wiring's footer (second use; CODE-7)
const mmss = (ms: number): string =>
{
	const s = Math.max(0, Math.round(ms / 1000));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function meters_make(breaker: t_breaker, world: t_meters_world)
	: t_meters
{
	const { player, prog, vol } = world;
	let host: t_meters_host | null = null;
	let drag_frac: number | null = null;
	const covered = new Set<t_meters_host>();
	// takes a running drag's listeners off; not breaker.on, whose undo list
	// would grow with every drag
	const drags = new Set<() => void>();

	const sync = (): void =>
	{
		if (!host?.is_column())
			return;
		let d = 0;
		let p = 0;
		let v = 0;
		try
		{
			d = player.duration_ms();
			p = player.progress_ms();
			v = player.volume() ?? 0;
		}
		catch
		{
			return;
		}
		let f = 0;
		if (drag_frac !== null)
			f = drag_frac;
		else if (d > 0)
			f = p / d;
		let at_ms = p;
		if (drag_frac !== null)
			at_ms = f * d;
		prog.set_fill(clamp01(f).toFixed(4));
		prog.set_top(`[${mmss(at_ms)}]`);
		prog.set_bottom(`[${mmss(d)}]`);
		vol.set_fill(clamp01(v).toFixed(4));
		vol.set_top("vol");
		vol.set_bottom(String(Math.round(v * 100)));
	};

	// the bar's cover is a 64 px thumbnail: big, it would blur, so the column
	// shows the 640 px one (CSS content on the img)
	const cover_sync = (): void =>
	{
		const h = world.host();
		if (!h)
			return;
		let uri = "";
		try
		{
			uri = player.cover_uri();
		}
		catch
		{
			/* not loaded yet */
		}
		const id = uri.match(/^spotify:image:([0-9a-f]+)$/)?.[1];
		let value = "";
		if (id)
			value = `url("https://i.scdn.co/image/${id}")`;
		h.set_cover(value);
		covered.add(h);
	};

	const place = (): void =>
	{
		const h = world.host();
		if (h && (host !== h || !prog.is_connected()))
		{
			host = h;
			h.append(prog, vol);
		}
		sync();
		cover_sync();
	};

	// volume follows the pointer; a seek happens once, on release (the meter
	// shows where it will land meanwhile)
	const apply = (meter: t_meters_meter, f: number, done: boolean): void =>
	{
		try
		{
			if (meter === vol)
				player.set_volume(f);
			else if (done)
				player.seek(Math.round(f * player.duration_ms()));
		}
		catch
		{
			/* player not ready */
		}
		if (meter === prog)
		{
			drag_frac = f;
			if (done)
				drag_frac = null;
		}
		sync();
	};

	const drag = (meter: t_meters_meter, e: PointerEvent): void =>
	{
		const frac = (ev: Event): number =>
		{
			const f = meter.down_at((ev as PointerEvent).clientY);
			if (meter === vol)
				return clamp01(1 - f);
			return clamp01(f);
		};
		const move = (ev: Event): void => apply(meter, frac(ev), false);
		const stop = (): void =>
		{
			meter.track.removeEventListener("pointermove", move);
			meter.track.removeEventListener("pointerup", up);
			meter.track.removeEventListener("pointercancel", cancel);
			drags.delete(stop);
		};
		const up = (ev: Event): void =>
		{
			stop();
			apply(meter, frac(ev), true);
		};
		const cancel = (): void =>
		{
			stop();
			drag_frac = null;
			sync();
		};

		if (e.button !== 0)
			return;
		e.preventDefault();
		meter.capture(e.pointerId);
		apply(meter, frac(e), false);
		meter.track.addEventListener("pointermove", move);
		meter.track.addEventListener("pointerup", up);
		meter.track.addEventListener("pointercancel", cancel);
		drags.add(stop);
	};

	const wheel = (e: Event): void =>
	{
		e.preventDefault();
		const step = Math.sign((e as WheelEvent).deltaY) * WHEEL_STEP;
		try
		{
			player.set_volume(clamp01((player.volume() ?? 0) - step));
		}
		catch
		{
			/* not ready */
		}
		sync();
	};

	for (const meter of [prog, vol])
	{
		breaker.on(meter.track, "pointerdown",
			(e: Event) => drag(meter, e as PointerEvent));
	}
	breaker.on(vol.track, "wheel", wheel, { passive: false });

	// mirror play state and volume onto the bar, for the glyph before the
	// title and the number by the volume meter
	const sync_bar = (): void =>
	{
		const bar = world.bar();
		if (!bar)
			return;
		const label = bar.play_label();
		if (label)
		{
			let playing = "0";
			if (/^pause/i.test(label))
				playing = "1";
			bar.set_play(playing);
		}
		let volume: string;
		try
		{
			volume = String(Math.round((player.volume() ?? 0) * 100));
		}
		catch
		{
			return;
		}
		bar.set_volume(volume);
	};

	const on_progress = breaker.guard("vmProgress", sync, 200);
	const on_song = breaker.guard("vmSong", () =>
	{
		cover_sync();
		sync();
	}, 50);
	const sync_soon = (): void =>
	{
		breaker.later("sync", sync_bar, BAR_DELAY_MS);
	};
	const heard: [t_meters_event, () => void][] =
	[
		["onprogress", on_progress], ["songchange", on_song],
		["onvolume", on_song], ["onplaypause", sync_soon],
		["onvolume", sync_soon], ["songchange", sync_soon],
	];
	for (const [event, fn] of heard)
	{
		try
		{
			player.listen(event, fn);
		}
		catch
		{
			/* old Spicetify: the tick still updates */
		}
	}

	const dispose = (): void =>
	{
		for (const stop of drags)
			stop();
		for (const [event, fn] of heard)
		{
			try
			{
				player.unlisten(event, fn);
			}
			catch
			{
				/* gone */
			}
		}
		const bar = world.bar();
		bar?.set_play(null);
		bar?.set_volume(null);
		for (const h of covered)
			h.set_cover("");
		prog.remove();
		vol.remove();
	};

	return { place, sync_bar, dispose };
}

type t_browser_meter = t_meters_meter & { el: HTMLElement };

// one meter's nodes; the setters write only on a change
function meters_browser_meter(kind: string, title: string): t_browser_meter
{
	const el = document.createElement("div");
	el.className = `tui-vm ${kind}`;
	el.innerHTML = `<span class="a"></span><div class="m" title="${title}">`
		+ "<i></i></div><span class=\"b\"></span>";
	const part = (selector: string): HTMLElement =>
		el.querySelector<HTMLElement>(selector)!;
	const track = part(".m");
	const fill = part("i");
	const set_text = (node: HTMLElement, text: string): void =>
	{
		if (node.textContent !== text)
			node.textContent = text;
	};
	return {
		el,
		track,
		down_at: (client_y) =>
		{
			const r = track.getBoundingClientRect();
			return (client_y - r.top) / r.height;
		},
		capture: (id) => track.setPointerCapture(id),
		is_connected: () => el.isConnected,
		set_fill: (fraction) =>
		{
			if (fill.style.getPropertyValue("--f") !== fraction)
				fill.style.setProperty("--f", fraction);
		},
		set_top: (text) => set_text(part(".a"), text),
		set_bottom: (text) => set_text(part(".b"), text),
		remove: () => el.remove(),
	};
}

function meters_browser_host(el: HTMLElement): t_meters_host
{
	return {
		is_column: () => el.dataset.tuiOrient === "col",
		append: (a, b) =>
			el.append((a as t_browser_meter).el, (b as t_browser_meter).el),
		set_cover: (value) =>
		{
			if (el.style.getPropertyValue("--tui-cover") === value)
				return;
			if (value)
				el.style.setProperty("--tui-cover", value);
			else
				el.style.removeProperty("--tui-cover");
		},
	};
}

function meters_browser_bar(bar: Element): t_meters_bar
{
	const tag = (el: HTMLElement | null, name: string,
		value: string | null): void =>
	{
		if (!el)
			return;
		if (value === null)
			el.removeAttribute(name);
		else if (el.getAttribute(name) !== value)
			el.setAttribute(name, value);
	};
	return {
		play_label: () => bar.querySelector(
			"[data-testid=\"control-button-playpause\"]")
			?.getAttribute("aria-label") ?? "",
		set_play: (value) => tag(bar as HTMLElement, "data-tui-play", value),
		set_volume: (value) => tag(bar.querySelector<HTMLElement>(
			"[data-testid=\"volume-bar\"]"), "data-tui-vol", value),
	};
}

function meters_browser_player(): t_meters_player
{
	return {
		duration_ms: () => Spicetify.Player.getDuration(),
		progress_ms: () => Spicetify.Player.getProgress(),
		volume: () => Spicetify.Player.getVolume(),
		set_volume: (f) => Spicetify.Player.setVolume(f),
		seek: (ms) => Spicetify.Player.seek(ms),
		cover_uri: () =>
			Spicetify.Player.data?.item?.metadata?.image_xlarge_url ?? "",
		listen: (event, fn) => Spicetify.Player.addEventListener(event, fn),
		unlisten: (event, fn) =>
			Spicetify.Player.removeEventListener(event, fn),
	};
}

export function meters_browser_world(
	host: () => HTMLElement | null | undefined,
	bar_selector: string): t_meters_world
{
	// one value per element: meters_make tells hosts apart by identity
	const hosts = new WeakMap<HTMLElement, t_meters_host>();
	return {
		player: meters_browser_player(),
		prog: meters_browser_meter("prog", "seek"),
		vol: meters_browser_meter("vol", "volume (wheel: ±5)"),
		host: () =>
		{
			const el = host();
			if (!el)
				return null;
			const value = hosts.get(el) ?? meters_browser_host(el);
			hosts.set(el, value);
			return value;
		},
		bar: () =>
		{
			const el = document.querySelector(bar_selector);
			if (!el)
				return null;
			return meters_browser_bar(el);
		},
	};
}
