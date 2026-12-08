// sys/breaker: one circuit breaker for every observer, timer, frame and
// listener: a handler that runs away disposes the extension instead of
// freezing Spotify.

export type t_handle = number;

export type t_breaker_world =
{
	now_ms: () => number;
	set_timeout: (fn: () => void, ms: number) => t_handle;
	clear_timeout: (h: t_handle) => void;
	set_interval: (fn: () => void, ms: number) => t_handle;
	clear_interval: (h: t_handle) => void;
	request_frame: (fn: () => void) => t_handle;
	cancel_frame: (h: t_handle) => void;
	report: (message: string, error?: unknown) => void;
};

export type t_listener = EventListenerOrEventListenerObject;
export type t_listen_options = boolean | AddEventListenerOptions;

export type t_breaker =
{
	runaway: (name: string, limit?: number) => boolean;
	guard: <A extends unknown[], R>(name: string,
		fn: (this: unknown, ...a: A) => R, limit?: number)
		=> (this: unknown, ...a: A) => R | undefined;
	later: (name: string, fn: () => void, ms: number) => t_handle;
	cancel: (h: t_handle) => void;
	next_frame: (name: string, fn: () => void) => t_handle;
	every: (name: string, fn: () => void, ms: number, limit?: number)
		=> t_handle;
	on: (target: EventTarget, type: string, fn: t_listener,
		options?: t_listen_options) => void;
	is_dead: () => boolean;
	is_disposed: () => boolean;
	dispose: () => void;
};

type t_hits = { t: number; n: number };

export function breaker_make(world: t_breaker_world, on_trip: () => void)
	: t_breaker
{
	let dead = false;
	let disposed = false;
	const hits = new Map<string, t_hits>();
	const timeouts = new Set<t_handle>();
	const intervals = new Set<t_handle>();
	const frames = new Set<t_handle>();
	const undo: (() => void)[] = [];

	// more than `limit` calls of one name within a second is a feedback loop
	const runaway = (name: string, limit = 300): boolean =>
	{
		if (dead)
			return true;
		const t = world.now_ms();
		let h = hits.get(name);
		if (!h || t - h.t > 1000)
		{
			h = { t, n: 0 };
			hits.set(name, h);
		}
		if (++h.n <= limit)
			return false;
		world.report(`runaway ${name}: disabling`);
		try
		{
			on_trip();
		}
		catch (e)
		{
			world.report("dispose failed", e);
		}
		dead = true;
		return true;
	};

	const guard = <A extends unknown[], R>(name: string,
		fn: (this: unknown, ...a: A) => R, limit?: number) =>
		function (this: unknown, ...a: A): R | undefined
		{
			if (runaway(name, limit))
				return undefined;
			return fn.apply(this, a);
		};

	const later = (name: string, fn: () => void, ms: number): t_handle =>
	{
		const g = guard(name, fn);
		const t = world.set_timeout(() =>
		{
			timeouts.delete(t);
			g();
		}, ms);
		timeouts.add(t);
		return t;
	};

	const cancel = (h: t_handle): void =>
	{
		if (intervals.delete(h))
		{
			world.clear_interval(h);
			return;
		}
		world.clear_timeout(h);
		timeouts.delete(h);
	};

	const next_frame = (name: string, fn: () => void): t_handle =>
	{
		const g = guard(name, fn);
		const r = world.request_frame(() =>
		{
			frames.delete(r);
			g();
		});
		frames.add(r);
		return r;
	};

	const every = (name: string, fn: () => void, ms: number, limit?: number)
		: t_handle =>
	{
		const h = world.set_interval(guard(name, fn, limit), ms);
		intervals.add(h);
		return h;
	};

	const on = (target: EventTarget, type: string, fn: t_listener,
		options?: t_listen_options): void =>
	{
		target.addEventListener(type, fn, options);
		undo.push(() => target.removeEventListener(type, fn, options));
	};

	const dispose = (): void =>
	{
		if (disposed)
			return;
		disposed = true;
		dead = true;
		for (const h of intervals)
			world.clear_interval(h);
		for (const h of timeouts)
			world.clear_timeout(h);
		for (const h of frames)
			world.cancel_frame(h);
		intervals.clear();
		timeouts.clear();
		frames.clear();
		for (const f of undo)
			f();
		undo.length = 0;
	};

	return {
		runaway, guard, later, cancel, next_frame, every, on, dispose,
		is_dead: () => dead,
		is_disposed: () => disposed,
	};
}

// the real world: the page's clock, timers and frames, errors to the console
export function breaker_browser_world(prefix: string): t_breaker_world
{
	const report = (message: string, error?: unknown): void =>
	{
		if (error === undefined)
			console.error(`${prefix} ${message}`);
		else
			console.error(`${prefix} ${message}`, error);
	};
	return {
		now_ms: () => performance.now(),
		set_timeout: (fn, ms) => window.setTimeout(fn, ms),
		clear_timeout: (h) => window.clearTimeout(h),
		set_interval: (fn, ms) => window.setInterval(fn, ms),
		clear_interval: (h) => window.clearInterval(h),
		request_frame: (fn) => window.requestAnimationFrame(fn),
		cancel_frame: (h) => window.cancelAnimationFrame(h),
		report,
	};
}
