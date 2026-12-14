// sys/switch: the switch row in the top bar. One key shows or hides the HUD;
// the others switch the panes between the preset arrangements (core/layout)
// and the user's own last one. Ctrl+Alt+1…4 press the arrangement keys.
import {
	LAYOUT_PRESETS, layout_same, layout_valid,
} from "../../core/layout/index.ts";
import type { t_tree } from "../../core/layout/index.ts";
import type { t_breaker } from "../breaker/index.ts";

export type t_switch_key =
{
	target: EventTarget;
	set_lit: (on: boolean) => void;
	set_hidden: (on: boolean) => void;
	remove: () => void;
};

export type t_switch_world =
{
	add_key: (label: string, hint: string) => t_switch_key;
	dock: () => void;
	stop: () => void;
	load_own: () => string | null;
	save_own: (text: string) => void;
	key_target: EventTarget;
};

export type t_switch_layout =
{
	tree: () => t_tree;
	set_tree: (tree: t_tree) => void;
};

type t_switch_button =
{
	set_active: (on: boolean) => void;
	remove: () => void;
};

type t_switch =
{
	hud_key: (on_click: () => void, active: boolean) => t_switch_button;
	strip_key: (on_click: () => void, active: boolean) => t_switch_button;
	sync: () => void;
	dock: () => void;
	dispose: () => void;
};

const HUD_HINT = "show or hide audio-hud (Ctrl+Alt+H)";
const STRIP_HINT = "the library in a row drawn by tui-hud itself "
	+ "(off: Spotify's own list)";
const OWN_HINT = "your own arrangement, as you last left it";

export function switch_make(breaker: t_breaker, world: t_switch_world,
	layout: t_switch_layout): t_switch
{
	let own_text = world.load_own();
	let own = saved_own(own_text);
	// the tree the keys were last lit for (trees are never changed in
	// place: another arrangement is another value)
	let lit_for: t_tree | null = null;
	let lit = -1;

	/* 1. the keys, in the row's order: the HUD's, the strip's, the
	   presets', own */
	const hud = world.add_key("hud", HUD_HINT);
	const strip = world.add_key("strip", STRIP_HINT);
	const keys = LAYOUT_PRESETS.map((p, i) => world.add_key(p.name,
		`the ${p.name} arrangement (Ctrl+Alt+${i + 1})`));
	const own_at = keys.length;
	keys.push(world.add_key("own", `${OWN_HINT} (Ctrl+Alt+${own_at + 1})`));
	hud.set_hidden(true);
	strip.set_hidden(true);
	keys[own_at].set_hidden(!own);

	/* 2. a key asks for its arrangement */
	const press = (at: number): void =>
	{
		if (at < own_at)
			layout.set_tree(LAYOUT_PRESETS[at].tree);
		else if (own)
			layout.set_tree(own);
	};
	keys.forEach((key, at) =>
		breaker.on(key.target, "click", () => press(at)));
	breaker.on(world.key_target, "keydown", (event: Event) =>
	{
		const e = event as KeyboardEvent;
		if (!e.ctrlKey || !e.altKey || e.shiftKey || e.metaKey)
			return;
		// the key's place, not its letter: the digit row types other
		// characters in some keyboard layouts (Thai)
		const digit = /^Digit([1-9])$/.exec(e.code);
		const at = Number(digit?.[1] ?? 0) - 1;
		if (at < 0 || at > own_at || (at === own_at && !own))
			return;
		e.preventDefault();
		press(at);
	}, true);

	/* 3. the key of the arrangement shown is lit; one that is no preset
	   is the user's own, kept to come back to */
	const sync = (): void =>
	{
		const tree = layout.tree();
		if (tree === lit_for)
			return;
		lit_for = tree;
		let at = LAYOUT_PRESETS.findIndex((p) => layout_same(p.tree, tree));
		if (at < 0)
		{
			const text = JSON.stringify(tree);

			at = own_at;
			own = tree;
			keys[own_at].set_hidden(false);
			if (text !== own_text)
				world.save_own(text);
			own_text = text;
		}
		if (at === lit)
			return;
		keys[lit]?.set_lit(false);
		keys[at].set_lit(true);
		lit = at;
	};

	// a key another folder owns as its button: hidden until asked for
	const lend = (key: t_switch_key) =>
		(on_click: () => void, active: boolean): t_switch_button =>
		{
			key.set_hidden(false);
			key.set_lit(active);
			breaker.on(key.target, "click", on_click);
			return { set_active: key.set_lit, remove: key.remove };
		};

	return {
		sync,
		hud_key: lend(hud),
		strip_key: lend(strip),
		dock: () => world.dock(),
		dispose: () => world.stop(),
	};
}

// the saved arrangement, checked where it comes in (CODE-6)
function saved_own(text: string | null): t_tree | null
{
	try
	{
		const tree: unknown = JSON.parse(text ?? "null");
		if (layout_valid(tree))
			return tree;
	}
	catch
	{
		/* not JSON: none */
	}
	return null;
}

// the row on the page, made here once
export function switch_browser_world(owner_id: string): t_switch_world
{
	const row = document.createElement("div");
	const own_name = `${owner_id}:own`;

	row.className = "tui-switch";
	return {
		add_key: (label, hint) =>
		{
			const b = document.createElement("button");
			b.type = "button";
			b.textContent = label;
			b.title = hint;
			b.dataset.tuiKey = label;
			row.appendChild(b);
			return {
				target: b,
				set_lit: (on) => b.setAttribute("aria-pressed", String(on)),
				set_hidden: (on) =>
				{
					b.hidden = on;
				},
				remove: () => b.remove(),
			};
		},
		dock: () =>
		{
			const nav = document.getElementById("global-nav-bar");
			if (nav && row.parentElement !== nav)
				nav.appendChild(row);
		},
		stop: () => row.remove(),
		load_own: () => localStorage.getItem(own_name),
		save_own: (text) => localStorage.setItem(own_name, text),
		key_target: document,
	};
}
