// sys/scan: tags Spotify's structure for the stylesheet, and hands the nodes
// it adds to the painter, a batch at a time.
import type { t_breaker, t_handle } from "../breaker/index.ts";
import type { t_paint_el } from "../paint/index.ts";

export type t_scan_el =
{
	nodeType: number;
	isConnected: boolean;
	children: Iterable<t_scan_el>;
	parentElement: t_scan_el | null;
	classList: { contains: (name: string) => boolean };
	closest: (selector: string) => t_scan_el | null;
	querySelector: (selector: string) => t_scan_el | null;
	querySelectorAll: (selector: string) => Iterable<t_scan_el>;
	getAttribute: (name: string) => string | null;
	hasAttribute: (name: string) => boolean;
	setAttribute: (name: string, value: string) => void;
	removeAttribute: (name: string) => void;
};

export type t_scan_added = { addedNodes: Iterable<t_scan_el> };

export type t_scan_world =
{
	root: t_scan_el;
	grid: () => t_scan_el | null | undefined;
	grid_area: (el: t_scan_el) => string;
	all: (selector: string) => Iterable<t_scan_el>;
	watch: (fn: (records: Iterable<t_scan_added>) => void,
		options: { childList: boolean; subtree: boolean }) => () => void;
	classify: (el: t_scan_el) => void;
	ramp: () => void;
	scanned: () => void;
};

export type t_scan =
{
	tag_structure: () => void;
	tag_grid: () => void;
	queue_root: () => void;
	dispose: () => void;
};

export const SCAN_DELAY_MS = 250;

export function scan_make(breaker: t_breaker, world: t_scan_world,
	owner_id: string): t_scan
{
	const tagged = new Set<t_scan_el>();
	let pending = new Set<t_scan_el>();
	let timer: t_handle = 0;

	const tag = (el: t_scan_el, name: string, on: boolean): void =>
	{
		if (!on)
		{
			if (el.hasAttribute(name))
				el.removeAttribute(name);
			return;
		}
		if (el.hasAttribute(name))
			return;
		el.setAttribute(name, "");
		tagged.add(el);
	};

	const tag_grid = (): void =>
	{
		const g = world.grid();

		if (g?.parentElement?.classList.contains("Root"))
			tag(g, "data-tui-grid", true);
	};

	// set here instead of :has() in the stylesheet (a :has() is re-evaluated
	// by every forced style recalc)
	const tag_structure = (): void =>
	{
		/* 1. the grid's children by their own area, and the grid */
		for (const e of world.grid()?.children ?? [])
		{
			// a child layout places computes to our area, not Spotify's, and
			// nothing needs it (layout knows it by its own tag): none, so the
			// result does not depend on who came first
			if (e.hasAttribute("data-tui-overlay"))
			{
				e.removeAttribute("data-tui-area");
				continue;
			}
			if (e.getAttribute("data-tui-area"))
				continue;
			e.setAttribute("data-tui-area", world.grid_area(e));
			tagged.add(e);
		}
		tag_grid();
		/* 2. track lists' header rows */
		for (const h of world.all("[role=\"columnheader\"]"))
		{
			const p = h.closest("[role=\"row\"]")?.parentElement;

			if (p?.getAttribute("role") === "presentation")
				tag(p, "data-tui-thead", true);
		}
		/* 3. an entity header's lines other than the title */
		for (const t of world.all(".main-entityHeader-headerText"))
		{
			for (const c of t.children)
				tag(c, "data-tui-sub", !c.querySelector("h1"));
		}
		/* 4. forget what left the page */
		for (const e of [...tagged])
		{
			if (!e.isConnected)
				tagged.delete(e);
		}
	};

	const flush = breaker.guard("flush", () =>
	{
		timer = 0;
		const roots = pending;

		pending = new Set();
		tag_structure();
		for (const n of roots)
		{
			if (!n.isConnected || n.closest(`[role="row"], #${owner_id}`))
				continue;
			world.classify(n);
			for (const el of n.querySelectorAll("div, section, header, a"))
			{
				if (!el.closest("[role=\"row\"]"))
					world.classify(el);
			}
		}
		world.ramp();
		world.scanned();
	});

	// elements only: a Text node swap (our own pane footers, every second and
	// every scrolled frame) is not news
	const queue = (n: t_scan_el): void =>
	{
		if (n.nodeType !== 1)
			return;
		pending.add(n);
		if (!timer)
			timer = breaker.later("scan", flush, SCAN_DELAY_MS);
	};

	const added = breaker.guard("mo", (records: Iterable<t_scan_added>) =>
	{
		for (const m of records)
		{
			for (const n of m.addedNodes)
				queue(n);
		}
	}, 600);
	const stop = world.watch(added, { childList: true, subtree: true });

	queue(world.root);

	const dispose = (): void =>
	{
		stop();
		for (const e of tagged)
		{
			for (const name of ["data-tui-grid", "data-tui-thead",
				"data-tui-sub", "data-tui-area"])
				e.removeAttribute(name);
		}
		tagged.clear();
	};

	return {
		tag_structure,
		tag_grid,
		queue_root: () => queue(world.root),
		dispose,
	};
}

export function scan_browser_world(grid: () => Element | null | undefined,
	paint: { classify: (el: t_paint_el) => void; ramp: () => void },
	scanned: () => void): t_scan_world
{
	const root = document.querySelector(".Root") ?? document.body;

	return {
		root: root as unknown as t_scan_el,
		grid: () => grid() as unknown as t_scan_el | null | undefined,
		grid_area: (el) =>
			getComputedStyle(el as unknown as Element).gridArea,
		all: (s) => document.querySelectorAll(s) as unknown as
			Iterable<t_scan_el>,
		watch: (fn, options) =>
		{
			const mo = new MutationObserver((records) =>
				fn(records as unknown as Iterable<t_scan_added>));

			mo.observe(root, options);
			return () => mo.disconnect();
		},
		classify: (el) => paint.classify(el as unknown as t_paint_el),
		ramp: () => paint.ramp(),
		scanned,
	};
}
