// sys/hud: audio-hud docked as pane [4]: the pane, the iframe that is the HUD
// while it is shown and its server answers, and the toggle (player-bar button
// and Ctrl+Alt+H).
import type { t_breaker, t_handle } from "../breaker/index.ts";
import type { t_dissolver, t_dissolve_el } from "../dissolve/index.ts";

type t_hud_frame =
{
	remove: () => void;
	set_pointer: (on: boolean) => void;
};

type t_hud_class = "offline" | "collapsed";

type t_hud_view =
{
	el: t_dissolve_el;
	set_class: (name: t_hud_class, on: boolean) => void;
	open_frame: () => t_hud_frame;
	dock: () => void;
	stop: () => void;
};

type t_hud_button =
{
	set_active: (on: boolean) => void;
	remove: () => void;
};

export type t_hud_world =
{
	now_ms: () => number;
	probe: () => Promise<unknown>;
	load_shown: () => boolean;
	save_shown: (on: boolean) => void;
	view: t_hud_view;
	make_button: (on_click: () => void, active: boolean) => t_hud_button | null;
	key_target: EventTarget;
	on_layout: () => void;
};

type t_hud =
{
	el: t_dissolve_el;
	is_shown: () => boolean;
	is_up: () => boolean;
	show: (on: boolean) => void;
	start: () => void;
	tick: () => void;
	block_pointer: (on: boolean) => void;
	dock: () => void;
	dispose: () => void;
};

const HUD_ALIVE_MS = 5000;
// how long a shown HUD keeps its place while its server starts
const HUD_GRACE_MS = 10000;

// the player-bar button's icon: bars of a meter
const ICON = "<svg viewBox=\"0 0 16 16\" width=\"16\" height=\"16\" "
	+ "fill=\"currentColor\"><path d=\"M1 13h2V7H1zm3 0h2V3H4zm3 0h2V9H7zm3 "
	+ "0h2V5h-2zm3 0h2v-3h-2z\"/></svg>";

// the HUD URL from settings, kept only when it is an http(s) URL
export function hud_url_checked(text: string | null, fallback: string): string
{
	if (!text)
		return fallback;
	try
	{
		const u = new URL(text);
		if (u.protocol === "http:" || u.protocol === "https:")
			return text;
		return fallback;
	}
	catch
	{
		return fallback;
	}
}

export function hud_make(breaker: t_breaker, world: t_hud_world,
	dissolver: t_dissolver): t_hud
{
	const view = world.view;
	let shown = world.load_shown();
	// a shown HUD is in the layout from the start: its server starts with
	// Spotify, and a pane popping in later would move every other one
	let offline = !shown;
	let grace: t_handle | null = null;
	let collapsed = !shown;
	let probing = false;
	let alive_at = 0;
	let frame: t_hud_frame | null = null;
	let disposed = false;

	view.set_class("offline", offline);

	const set_offline = (v: boolean): void =>
	{
		if (offline === v)
			return;
		offline = v;
		view.set_class("offline", v);
		try
		{
			world.on_layout();
		}
		catch
		{
			/* before the layout exists */
		}
	};

	const set_collapsed = (v: boolean): void =>
	{
		collapsed = v;
		view.set_class("collapsed", v);
	};

	const drop_frame = (): void =>
	{
		frame?.remove();
		frame = null;
	};

	const end_grace = (): void =>
	{
		if (grace !== null)
			breaker.cancel(grace);
		grace = null;
	};

	// no server by then, no pane: it leaves the layout until a probe finds one
	if (shown)
	{
		grace = breaker.later("hud-grace", () =>
		{
			grace = null;
			if (!frame)
				set_offline(true);
		}, HUD_GRACE_MS);
	}

	// the iframe is the HUD itself; it exists only while the pane is shown,
	// so hiding it stops the capture. Reachability first: a dead server
	// gets a hint, not an error page
	const connect = async (): Promise<void> =>
	{
		if (!shown || frame || probing)
			return;
		probing = true;
		try
		{
			await world.probe();
			// (an answer that lands after dispose must not lay the panes
			// out again: by then they may be the next instance's)
			if (disposed)
				return;
			if (shown && !frame)
				frame = view.open_frame();
			end_grace();
			set_offline(false);
		}
		catch
		{
			if (disposed)
				return;
			drop_frame();
			if (grace === null)
				set_offline(true);
		}
		finally
		{
			probing = false;
		}
	};

	// while it shows, the server is checked now and then
	const alive = async (): Promise<void> =>
	{
		if (!frame || probing || world.now_ms() - alive_at < HUD_ALIVE_MS)
			return;
		alive_at = world.now_ms();
		probing = true;
		try
		{
			await world.probe();
		}
		catch
		{
			if (disposed)
				return;
			drop_frame();
			set_offline(true);
		}
		finally
		{
			probing = false;
		}
	};

	let button: t_hud_button | null = null;

	const show = (v: boolean): void =>
	{
		const changed = v !== shown;
		shown = v;
		world.save_shown(v);
		button?.set_active(v);
		if (v)
		{
			set_collapsed(false);
			world.on_layout();
			if (changed)
				dissolver.play(view.el, "in");
			void connect();
			return;
		}
		if (!changed)
			return;
		// dissolve out first; the collapse (and the iframe) waits for it
		dissolver.play(view.el, "out", { after: () =>
		{
			if (shown)
				return;
			set_collapsed(true);
			world.on_layout();
			drop_frame();
		} });
	};

	view.set_class("collapsed", collapsed);
	button = world.make_button(() => show(!shown), shown);
	breaker.on(world.key_target, "keydown", (e: Event) =>
	{
		const k = e as KeyboardEvent;
		if (!k.ctrlKey || !k.altKey || k.shiftKey)
			return;
		if (k.key.toLowerCase() !== "h")
			return;
		k.preventDefault();
		show(!shown);
	}, true);

	const dispose = (): void =>
	{
		disposed = true;
		try
		{
			button?.remove();
		}
		catch
		{
			/* gone */
		}
		view.stop();
	};

	return {
		el: view.el,
		is_shown: () => shown,
		is_up: () => !collapsed && !offline,
		show,
		start: () =>
		{
			if (shown)
				void connect();
		},
		tick: () =>
		{
			if (shown && !frame)
				void connect();
			else
				void alive();
		},
		block_pointer: (on) => frame?.set_pointer(!on),
		dock: () => view.dock(),
		dispose,
	};
}

// the pane on the page, made here once
function hud_browser_view(id: string, hud_url: string,
	grid: () => Element | null | undefined): t_hud_view
{
	const pane = document.createElement("div");
	pane.id = id;
	pane.innerHTML = "<div class=\"msg\">connecting to <b>audio-hud</b>…</div>";
	const msg = pane.querySelector<HTMLElement>(".msg");
	return {
		el: pane,
		set_class: (name, on) => void pane.classList.toggle(name, on),
		open_frame: () =>
		{
			const f = document.createElement("iframe");
			f.src = hud_url;
			f.allow = "autoplay";
			pane.appendChild(f);
			if (msg)
				msg.hidden = true;
			return {
				remove: () => f.remove(),
				set_pointer: (on) =>
				{
					f.style.pointerEvents = on ? "" : "none";
				},
			};
		},
		dock: () =>
		{
			const g = grid();
			if (g && pane.parentElement !== g)
				g.appendChild(pane);
		},
		stop: () =>
		{
			pane.classList.remove("tui-in", "tui-out");
			pane.remove();
		},
	};
}

// Spicetify's player-bar button; kept even when register() fails (as before)
function hud_browser_button(on_click: () => void, active: boolean)
	: t_hud_button | null
{
	let b: Spicetify.Playbar.Button;
	try
	{
		b = new Spicetify.Playbar.Button("audio-hud", ICON, on_click, false,
			active);
	}
	catch
	{
		return null; /* old Spicetify: the key still works */
	}
	try
	{
		b.register();
	}
	catch
	{
		/* as before: the button value is kept */
	}
	return {
		set_active: (on) =>
		{
			b.active = on;
		},
		remove: () => b.deregister(),
	};
}

export function hud_browser_world(id: string, hud_url: string,
	grid: () => Element | null | undefined, on_layout: () => void): t_hud_world
{
	const theme = new URL("/theme", hud_url);
	return {
		now_ms: () => performance.now(),
		// bounded: a probe that never settles would leave the pane on
		// "connecting…" for good
		probe: () => fetch(theme, { mode: "no-cors", cache: "no-store",
			signal: AbortSignal.timeout(3000) }),
		load_shown: () => localStorage.getItem(`${id}:shown`) !== "0",
		save_shown: (on) => localStorage.setItem(`${id}:shown`, on ? "1" : "0"),
		view: hud_browser_view(id, hud_url, grid),
		make_button: hud_browser_button,
		key_target: document,
		on_layout,
	};
}
