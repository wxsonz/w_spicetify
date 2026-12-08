// sys/hover: Spotify's hover reveals dissolve. Its hover rules are read from
// its own stylesheets (hashed class names are used live, never stored): every
// :hover / :focus-within rule that REVEALS something (opacity, visibility,
// display, width) becomes "play tui-dissolve-in when it shows", and the
// host's [data-tui-leave] (one delegated pointer listener) holds the target
// while tui-dissolve-out plays. A target counts only if a probe finds it
// really hidden at rest. Hover scale / rotate bumps are removed: no motion but
// dissolves.
// Hover HIGHLIGHTS (rows, cards, list items, menu items, library items, Home's
// shortcut tiles): one colour, the selection colour, switched at once. A
// dithered dissolve here was measured as the theme's main hover cost (a
// keyframe animation on a background restyles and repaints on the main thread
// every frame): style 1.6 s vs 0.3 s and 9-16 vs 2 frames over 33 ms per 3 s
// sweep (design/perf-handoff.md).
import type { t_breaker, t_handle } from "../breaker/index.ts";

export type t_hover_el =
{
	readonly isConnected: boolean;
	readonly parentElement: t_hover_el | null;
	closest(selector: string): t_hover_el | null;
	contains(other: t_hover_el): boolean;
	setAttribute(name: string, value: string): void;
	removeAttribute(name: string): void;
};

export type t_hover_decl =
{
	getPropertyValue(p: string): string;
	readonly opacity: string;
	readonly visibility: string;
	readonly display: string;
	readonly width: string;
	readonly maxWidth: string;
	readonly transform: string;
	readonly scale: string;
	readonly rotate: string;
};

export type t_hover_rule =
	| { kind: "style"; selector: string; style: t_hover_decl }
	| { kind: "group"; skip: boolean; rules: () => Iterable<t_hover_rule> };

export type t_hover_sheet =
{
	key: object;
	owned: boolean;
	rules: () => Iterable<t_hover_rule> | null;
};

export type t_hover_world =
{
	sheets: () => Iterable<t_hover_sheet>;
	supports: (selector: string) => boolean;
	query: (selector: string) => t_hover_el[];
	hidden_now: (el: t_hover_el, kinds: ReadonlySet<string>) => boolean;
	now_ms: () => number;
	reduced_motion: () => boolean;
	write_css: (text: string) => void;
	watch_head: (fn: (foreign_sheet_added: boolean) => void) => () => void;
	is_sheet_link: (target: EventTarget | null) => boolean;
	event_el: (e: Event) => t_hover_el | null;
	doc: EventTarget;
	root: EventTarget;
	clear_marks: () => void;
	stop: () => void;
	report_stats: (rules: number, kills: number) => void;
};

export type t_hover =
{
	probe_soon: () => void;
	navigated: () => void;
	dispose: () => void;
};

// hosts whose hover is a highlight: the selection colour, at once
export const HOVER_HL_HOSTS: readonly string[] = Object.freeze([
	"[data-testid=\"tracklist-row\"]", ".main-trackList-trackListRow",
	"[data-encore-id=\"card\"]", ".main-card-card",
	"[data-encore-id=\"listRow\"]", "[role=\"menuitem\"]",
	"#global-nav-bar #search-dropdown [role=\"option\"]",
	"#Desktop_LeftSidebar_Id [role=\"row\"][aria-setsize]",
	".view-homeShortcutsGrid-shortcut",
]);

// what the sheet walk cannot see: hosts that are not the hovered element's
// ancestor in the rule (:has), and things Spotify reveals from script.
// [selector, declarations that show it]
export const HOVER_HAND: readonly (readonly [string, string])[] =
	Object.freeze([
		["[data-npv-root]:is(:hover, :focus-within) "
			+ "button[aria-label=\"Hide Now Playing view\"]", "opacity: 1"],
		["[data-npv-root]:is(:hover, :focus-within) "
			+ "button[aria-label=\"Copy link to Song\"]", "opacity: 1"],
		["[data-encore-id=\"listRow\"]:hover button[aria-label=\"More\"]",
			"opacity: 1"],
		[".main-trackList-trackListHeader:hover "
			+ "button[aria-label=\"Change visible columns\"]", "opacity: 1"],
		[".main-trackList-trackListRow:hover:not(.main-trackList-disabled) "
			+ ".main-trackList-rowImagePlayButton", "opacity: 1"],
		[".main-card-cardContainer:hover .main-card-PlayButtonContainer",
			"opacity: 1; transform: translateY(0)"],
		[".view-homeShortcutsGrid-shortcut:hover "
			+ ".view-homeShortcutsGrid-PlayButtonContainer", "opacity: 1"],
	] as const);

type t_cand =
{
	in_sel: string;
	out_sel: string;
	host: string;
	target: string;
	decl: string;
	kinds: ReadonlySet<string>;
	state: "" | "yes" | "no";
	is_nested?: boolean;
	el0?: t_hover_el;
};

// what a candidate copies its declarations from (a rule's, or a HAND row)
type t_values = Pick<t_hover_decl, "getPropertyValue">;

const BUMP_KILL = "[data-encore-id^=\"button\"]:is(:hover, :active), "
	+ ".main-entityHeader-imageContainer:is(:hover, :active)";
const NO_ON = ":not([aria-checked=\"true\"])";
const NONE = ":not(*)"; // matches nothing (closest() needs a valid one)
const MASK = "-webkit-mask-size: 100% 100%; mask-size: 100% 100%; "
	+ "-webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;";
const STATE = String.raw`:hover|:focus-within|\[data-hovered(?:="true")?\]`;
const PSEUDO = new RegExp(String.raw`:is\(\s*(?:${STATE})`
	+ String.raw`(?:\s*,\s*(?:${STATE}))*\s*\)|${STATE}`, "g");
const REST =
	/:(?:hover|active|focus-visible|focus-within|focus)(?![-\w])|:has\(|::/;
const COPY: readonly string[] = Object.freeze([
	"opacity", "visibility", "display", "transform", "translate", "scale",
	"width", "max-width", "margin-inline-start", "margin-inline-end",
	"margin-left", "margin-right", "position",
]);

export function hover_make(breaker: t_breaker, world: t_hover_world,
	duration_ms: number): t_hover
{
	const cands = new Map<string, t_cand>(); // "host|rest"
	const kills = new Set<string>();
	const sheets_done = new WeakSet<object>();
	const leaving = new Map<t_hover_el, t_handle>();
	let chain: t_hover_el[] = []; // hovered hosts, innermost first
	let is_probe_dirty = true;
	let probe_at_ms = 0;
	let probe_timer: t_handle = 0;
	let sheets_timer: t_handle = 0;
	let sheet_key = "";
	let host_sel = NONE;

	function add_cand(part: string, st: t_values, kinds: ReadonlySet<string>)
		: void
	{
		/* 1. split at the last hover pseudo-class */
		const last = [...part.matchAll(PSEUDO)].at(-1);
		if (!last)
			return;
		let before = part.slice(0, last.index);
		let after = part.slice(last.index + last[0].length);

		/* 2. the pseudo may sit mid-compound (.row:hover:not(.x) .btn):
		   the rest of that compound belongs to the host */
		const i = compound_end(after);
		if (i >= after.length || !before.trim())
			return;
		before += after.slice(0, i);
		after = after.slice(i);
		const host = strip(before).trim();
		const rest = strip(after);
		if (REST.test(host + rest))
			return;
		// scrollbars and the meters are not hover reveals (the theme draws
		// them itself)
		if (/os-scrollbar|progress-bar|progressBar/i.test(host + rest))
			return;

		/* 3. a new candidate, if the page understands its selectors */
		const key = `${host}|${rest}`;
		if (cands.has(key))
			return;
		const in_sel = `${part}${NO_ON}`;
		const out_sel = `${host}[data-tui-leave]${rest}${NO_ON}`;
		const target = host + rest;
		if (![in_sel, out_sel, host, target].every(world.supports))
			return;
		let decl = "";
		for (const p of COPY)
		{
			const v = st.getPropertyValue(p);
			if (v)
				decl += `${p}: ${v} !important; `;
		}
		cands.set(key,
			{ in_sel, out_sel, host, target, decl, kinds, state: "" });
	}

	function walk_rules(rules: Iterable<t_hover_rule>): void
	{
		for (const r of rules)
		{
			if (r.kind === "group")
			{
				if (!r.skip)
					walk_rules(r.rules());
				continue;
			}
			if (!/:hover|:focus-within|:active|data-hovered/.test(r.selector))
				continue;
			const kinds = reveal_kinds(r.style);
			const is_bumping = !kinds.size && is_bump(r.style);
			if (!kinds.size && !is_bumping)
				continue;
			for (const part of split_top(r.selector))
			{
				if (part.includes("::") || part.includes(":has("))
					continue;
				if (is_bumping)
				{
					if (/:hover|:active|data-hovered/.test(part)
						&& world.supports(part))
						kills.add(part);
					continue;
				}
				if (/:hover|:focus-within|data-hovered/.test(part))
					add_cand(part, r.style, kinds);
			}
		}
	}

	function walk_sheets(): void
	{
		/* 1. the sheets not read yet */
		for (const sh of world.sheets())
		{
			if (sheets_done.has(sh.key) || sh.owned)
				continue;
			let rules: Iterable<t_hover_rule> | null;
			try
			{
				rules = sh.rules();
			}
			catch
			{
				sheets_done.add(sh.key); // cross-origin
				continue;
			}
			if (!rules)
				continue;
			sheets_done.add(sh.key);
			try
			{
				walk_rules(rules);
			}
			catch
			{
				/* a sheet we cannot read */
			}
		}

		/* 2. the hand-written reveals */
		for (const [sel, decl] of HOVER_HAND)
		{
			add_cand(sel, { getPropertyValue: (p) => decl_value(decl, p) },
				new Set(["o"]));
		}
		is_probe_dirty = true;
	}

	function probe(): void
	{
		let has_changed = false;

		probe_at_ms = world.now_ms();
		is_probe_dirty = false;
		for (const c of cands.values())
		{
			if (c.state !== "")
				continue; // decided; navigated() reopens the "no"s
			let els: t_hover_el[];
			try
			{
				els = world.query(c.target);
			}
			catch
			{
				c.state = "no";
				continue;
			}
			if (!els.length)
				continue; // nothing matching: not known yet
			const is_hidden = els.slice(0, 8)
				.some((el) => world.hidden_now(el, c.kinds));
			c.state = "no";
			if (is_hidden)
			{
				c.state = "yes";
				has_changed = true;
				c.el0 = els.find((el) => world.hidden_now(el, c.kinds))
					?? c.el0;
			}
		}
		if (has_changed)
			apply();
	}

	function apply(): void
	{
		/* 1. the reveals. A target inside another target of the same host
		   (play container → its button) is masked with the outer one only */
		const yes = [...cands.values()].filter((c) => c.state === "yes");
		for (const c of yes)
		{
			c.is_nested = yes.some((o) => o !== c && o.host === c.host
				&& o.el0 && c.el0 && o.el0 !== c.el0 && o.el0.contains(c.el0));
		}
		const marks = yes.map((c) => c.in_sel + (c.is_nested ? "n" : ""));
		const key = `${marks.join("\n")}|${kills.size}`;
		if (key === sheet_key)
			return;
		sheet_key = key;

		/* 2. highlights and bump kills */
		const highlights = HOVER_HL_HOSTS.map((h) => `${h}:hover`).join(",\n");
		const kill = [...kills, BUMP_KILL].filter(world.supports);
		let out = "/* hover highlights: the selection colour, one for all, "
			+ "switched at once (see HL_HOSTS) */\n"
			+ `${highlights} { background-color: var(--tui-sel) !important; `
			+ "background-image: none !important; }\n"
			+ "/* no hover motion: scale / rotate bumps off */\n"
			+ `${kill.join(",\n")} { transform: none !important; `
			+ "scale: none !important; rotate: none !important; }\n";

		/* 3. the dissolves */
		out += "@media (prefers-reduced-motion: no-preference) {\n";
		if (yes.length)
			out += dissolve_rules(yes);
		out += "}\n";
		world.write_css(out);
		const hosts = [...new Set(yes.map((c) => c.host))];
		host_sel = hosts.filter(world.supports).join(",") || NONE;
		world.report_stats(yes.length, kill.length);
	}

	const read_all = (): void =>
	{
		walk_sheets();
		probe();
		apply();
	};

	const sheets_soon = (): void =>
	{
		if (sheets_timer)
			return;
		sheets_timer = breaker.later("sheets", () =>
		{
			sheets_timer = 0;
			read_all();
		}, 400);
	};

	// probing is cheap but not free: only after the page changed (scan /
	// navigation), at most every 1.5 s
	const probe_soon = (): void =>
	{
		if (!is_probe_dirty && world.now_ms() - probe_at_ms <= 1500)
			return;
		if (probe_timer)
			return;
		probe_timer = breaker.later("probe", () =>
		{
			probe_timer = 0;
			probe();
		}, 300);
	};

	const navigated = (): void =>
	{
		for (const c of cands.values())
		{
			if (c.state === "no")
				c.state = "";
		}
		is_probe_dirty = true;
		breaker.later("h-probe", probe_soon, 900);
	};

	// keys revealed by hover: remember the hosts just left and keep
	// [data-tui-leave] on them while they dissolve out
	const unleave = (h: t_hover_el): void =>
	{
		const timer = leaving.get(h);
		if (timer !== undefined)
			breaker.cancel(timer);
		leaving.delete(h);
		h.removeAttribute("data-tui-leave");
	};

	const leave = (h: t_hover_el): void =>
	{
		if (!h.isConnected || world.reduced_motion())
			return;
		unleave(h);
		h.setAttribute("data-tui-leave", "");
		leaving.set(h, breaker.later("unleave", () => unleave(h),
			duration_ms + 20));
	};

	const hover_to = (h: t_hover_el | null): void =>
	{
		if (h === chain[0])
			return;
		const next: t_hover_el[] = [];
		let x = h;
		while (x && next.length < 8)
		{
			next.push(x);
			x = x.parentElement?.closest(host_sel) ?? null;
		}
		for (const old of chain)
		{
			if (!next.includes(old))
				leave(old);
		}
		for (const now of next)
		{
			if (leaving.has(now))
				unleave(now);
		}
		chain = next;
	};

	const unwatch = world.watch_head(breaker.guard("headMo", (is_added) =>
	{
		if (is_added)
			sheets_soon();
	}));
	breaker.on(world.doc, "load", (e) =>
	{
		if (world.is_sheet_link(e.target))
			sheets_soon();
	}, true);
	breaker.later("walk0", read_all, 300);
	apply();
	breaker.on(world.doc, "pointerover", (e) =>
	{
		if (breaker.is_dead())
			return;
		const el = world.event_el(e);
		if (el)
			hover_to(el.closest(host_sel));
	}, true);
	breaker.on(world.root, "pointerleave", () =>
	{
		if (!breaker.is_dead())
			hover_to(null);
	});

	const dispose = (): void =>
	{
		unwatch();
		for (const h of [...leaving.keys()])
			unleave(h);
		world.clear_marks();
		world.stop();
	};

	return { probe_soon, navigated, dispose };
}

function strip(selector: string): string
{
	return selector.replace(PSEUDO, "");
}

// where the compound that `after` starts in ends
function compound_end(after: string): number
{
	let depth = 0;
	let i = 0;

	for (; i < after.length; i++)
	{
		const ch = after[i];
		if (ch === "(" || ch === "[")
			depth++;
		else if (ch === ")" || ch === "]")
			depth--;
		else if (depth === 0 && /[\s>+~]/.test(ch))
			break;
	}
	return i;
}

// a selector list split at its top-level commas
function split_top(list: string): string[]
{
	const out: string[] = [];
	let depth = 0;
	let cur = "";

	for (const ch of list)
	{
		if (ch === "(" || ch === "[")
			depth++;
		else if (ch === ")" || ch === "]")
			depth--;
		if (ch === "," && depth === 0)
		{
			out.push(cur.trim());
			cur = "";
		}
		else
			cur += ch;
	}
	if (cur.trim())
		out.push(cur.trim());
	return out;
}

function reveal_kinds(st: t_hover_decl): Set<string>
{
	const kinds = new Set<string>();

	if (st.opacity !== "" && parseFloat(st.opacity) >= 0.99)
		kinds.add("o");
	if (st.visibility === "visible")
		kinds.add("v");
	if (st.display && st.display !== "none" && st.display !== "contents")
		kinds.add("d");
	for (const w of [st.width, st.maxWidth])
	{
		if (w && w !== "auto" && !/^0(?![.\d])/.test(w) && w !== "none")
			kinds.add("w");
	}
	return kinds;
}

function is_bump(st: t_hover_decl): boolean
{
	const t = st.transform;

	if (t && /scale|rotate/.test(t) && !/translate|matrix/.test(t)
		&& !/^scale\(\s*1\s*\)$/.test(t.trim()))
		return true;
	return [st.scale, st.rotate].some((v) => v && v !== "none" && v !== "1");
}

// one property of a HAND row's declarations
function decl_value(decl: string, property: string): string
{
	const rx = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`);
	return decl.match(rx)?.[1] ?? "";
}

function dissolve_rules(yes: readonly t_cand[]): string
{
	const shown = yes.filter((c) => !c.is_nested).map((c) => c.in_sel);
	let out = `${shown.join(",\n") || "#_"} { animation: tui-dissolve-in `
		+ `var(--tui-dis) linear backwards !important; ${MASK} }\n`;

	for (const c of yes)
	{
		let play = "";
		if (!c.is_nested)
		{
			play = "animation: tui-dissolve-out var(--tui-dis) linear "
				+ `forwards !important; ${MASK}`;
		}
		out += `${c.out_sel} { ${c.decl} pointer-events: none !important; `
			+ `${play} }\n`;
	}
	return out;
}

export function hover_browser_world(owner_id: string,
	report_stats: t_hover_world["report_stats"]): t_hover_world
{
	const sheet = document.createElement("style");

	sheet.id = `${owner_id}-dis`;
	document.head.appendChild(sheet);
	return {
		sheets: () => browser_sheets(owner_id),
		supports: (selector) =>
		{
			try
			{
				return CSS.supports(`selector(${selector})`);
			}
			catch
			{
				return false;
			}
		},
		query: (selector) =>
		{
			const els: unknown =
				Array.from(document.querySelectorAll(selector));
			return els as t_hover_el[];
		},
		hidden_now: (el, kinds) =>
		{
			const node = el as unknown as HTMLElement;
			const cs = getComputedStyle(node);
			return parseFloat(cs.opacity) < 0.05 || cs.visibility === "hidden"
				|| cs.display === "none"
				|| (kinds.has("w") && node.offsetWidth === 0);
		},
		now_ms: () => performance.now(),
		reduced_motion: () =>
			matchMedia("(prefers-reduced-motion: reduce)").matches,
		write_css: (text) =>
		{
			sheet.textContent = text;
		},
		watch_head: (fn) =>
		{
			const mo = new MutationObserver((ms) => fn(ms.some((m) =>
				Array.from(m.addedNodes).some((n) =>
					is_foreign_sheet(n, owner_id)))));
			mo.observe(document.head, { childList: true });
			return () => mo.disconnect();
		},
		is_sheet_link: (target) =>
			(target as Element | null)?.tagName === "LINK",
		event_el: (e) =>
		{
			if (!(e.target instanceof Element))
				return null;
			return e.target as unknown as t_hover_el;
		},
		doc: document,
		root: document.documentElement,
		clear_marks: () =>
		{
			for (const e of document.querySelectorAll("[data-tui-leave]"))
				e.removeAttribute("data-tui-leave");
		},
		stop: () => sheet.remove(),
		report_stats,
	};
}

function is_foreign_sheet(node: Node, owner_id: string): boolean
{
	const el = node as Element;

	return el.nodeType === 1 && /^(LINK|STYLE)$/.test(el.tagName)
		&& !el.id?.startsWith(owner_id);
}

function* browser_sheets(owner_id: string): Iterable<t_hover_sheet>
{
	for (const sh of document.styleSheets)
	{
		const owner = sh.ownerNode as Element | null;
		yield {
			key: sh,
			owned: owner?.id?.startsWith(owner_id) ?? false,
			rules: () =>
			{
				const rules = sh.cssRules;
				if (!rules)
					return null;
				return browser_rules(rules);
			},
		};
	}
}

function* browser_rules(rules: CSSRuleList): Iterable<t_hover_rule>
{
	for (const r of rules)
	{
		const any_rule = r as CSSStyleRule & CSSGroupingRule & CSSMediaRule
			& CSSSupportsRule;
		if (any_rule.selectorText !== undefined)
		{
			yield { kind: "style", selector: any_rule.selectorText,
				style: any_rule.style };
			continue;
		}
		const inner = any_rule.cssRules;
		if (!inner)
			continue;
		yield { kind: "group", skip: is_skipped(r),
			rules: () => browser_rules(inner) };
	}
}

// a group whose rules do not apply here
function is_skipped(r: CSSRule): boolean
{
	const media = (r as CSSMediaRule).media;

	if (media && !matchMedia(media.mediaText).matches)
		return true;
	if (window.CSSSupportsRule && r instanceof CSSSupportsRule
		&& !CSS.supports(r.conditionText))
		return true;
	return Boolean(window.CSSContainerRule && r instanceof CSSContainerRule);
}
