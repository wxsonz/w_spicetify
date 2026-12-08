// sys/arrange: the real page for arrange_make: the handles box, the drop
// target, the grid's computed tracks and the elements under the pointer.
import type { t_layout_el } from "../layout/index.ts";
import type {
	t_arrange_box, t_arrange_drop, t_arrange_inputs, t_arrange_seg,
	t_arrange_world,
} from "./arrange.ts";

const arrange_px = (list: string): number[] => list.split(" ").map(parseFloat);

function arrange_browser_box(): t_arrange_box
{
	const el = document.createElement("div");
	el.className = "tui-handles";
	document.body.appendChild(el);
	const kids = (): HTMLElement[] => [...el.children] as HTMLElement[];
	const put = (h: HTMLElement, s: t_arrange_seg): void =>
	{
		Object.assign(h.style, { left: `${s.left}px`, top: `${s.top}px`,
			width: `${s.width}px`, height: `${s.height}px` });
	};
	const of = (h: HTMLElement): { ax: "x" | "y"; i: number } =>
		({ ax: h.dataset.ax as "x" | "y", i: Number(h.dataset.i) });
	return {
		target: el,
		handle_of: (target) =>
		{
			const h = (target as Element).closest?.<HTMLElement>(
				".tui-handle");
			if (!h)
				return null;
			return {
				...of(h),
				target: h,
				capture: (id) => h.setPointerCapture(id),
				set_on: (on) => void h.classList.toggle("on", on),
			};
		},
		shown: () => kids().map(of),
		show: (segs) => el.replaceChildren(...segs.map((s) =>
		{
			const h = document.createElement("div");
			h.className = `tui-handle ${s.ax}`;
			h.dataset.ax = s.ax;
			h.dataset.i = String(s.i);
			h.title = "drag to resize · double-click to reset";
			put(h, s);
			return h;
		})),
		move: (segs) => kids().forEach((h, n) => put(h, segs[n])),
		is_dragging: () => !!el.querySelector(".on"),
		clear: () => el.replaceChildren(),
		remove: () => el.remove(),
	};
}

function arrange_browser_drop(): t_arrange_drop
{
	const el = document.createElement("div");
	el.className = "tui-drop";
	el.hidden = true;
	el.innerHTML = "<span></span>";
	document.body.appendChild(el);
	return {
		show: (r, label) =>
		{
			el.hidden = false;
			Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`,
				width: `${r.right - r.left}px`,
				height: `${r.bottom - r.top}px` });
			el.firstChild!.textContent = label;
		},
		hide: () =>
		{
			el.hidden = true;
		},
		remove: () => el.remove(),
	};
}

export function arrange_browser_world(owner_id: string,
	inputs: t_arrange_inputs): t_arrange_world
{
	const as_el = (el: t_layout_el): HTMLElement =>
	{
		const found: unknown = el;
		return found as HTMLElement;
	};
	const pane_of = (target: EventTarget | null): number | null =>
	{
		const host = (target as Element | null)?.closest?.<HTMLElement>(
			"[data-tui-pane]");
		if (!host)
			return null;
		return Number(host.dataset.tuiPane);
	};
	return {
		box: arrange_browser_box(),
		drop: arrange_browser_drop(),
		window,
		document,
		metrics: () =>
		{
			const g = inputs.grid();
			if (!g)
				return null;
			const cs = getComputedStyle(g);
			const r = g.getBoundingClientRect();
			return {
				cols: arrange_px(cs.gridTemplateColumns),
				rows: arrange_px(cs.gridTemplateRows),
				gap_x: parseFloat(cs.columnGap) || 0,
				gap_y: parseFloat(cs.rowGap) || 0,
				left: r.left + parseFloat(cs.paddingLeft)
					+ parseFloat(cs.borderLeftWidth),
				top: r.top + parseFloat(cs.paddingTop)
					+ parseFloat(cs.borderTopWidth),
			};
		},
		labels: () => [...document.querySelectorAll(".tui-frame > span")]
			.map((e) => e.getBoundingClientRect())
			.filter((r) => r.width > 0),
		watch_sizes: (fn) =>
		{
			const observer = new ResizeObserver(fn);
			return {
				observe: (el) => observer.observe(as_el(el)),
				stop: () => observer.disconnect(),
			};
		},
		pane_of,
		title_of: (target) =>
		{
			const el = target as Element | null;
			if (!el?.matches?.(".tui-frame .t, .tui-frame .t *"))
				return null;
			const number = pane_of(el.closest(".tui-frame"));
			const title = el.closest<HTMLElement>(".t")!;
			if (number === null)
				return null;
			return {
				number,
				target: title,
				capture: (id) => title.setPointerCapture(id),
			};
		},
		dock_area: () =>
		{
			const g = inputs.grid();
			if (!g)
				return null;
			const r = g.getBoundingClientRect();
			const nav = document.querySelector("#global-nav-bar");
			return {
				left: r.left, right: r.right, bottom: r.bottom,
				top: Math.max(r.top,
					nav?.getBoundingClientRect().bottom ?? r.top),
			};
		},
		rect_of: (el) => as_el(el).getBoundingClientRect(),
		set_lifted: (host, on) =>
		{
			document.documentElement.classList.toggle("tui-dragging", on);
			if (host)
				as_el(host).classList.toggle("tui-lifted", on);
		},
		sidebar: (host) =>
		{
			const input = as_el(host).querySelector<HTMLInputElement>(
				".LayoutResizer__input");
			if (!input)
				return null;
			return {
				min: input.min,
				max: input.max,
				// React watches the value through its own setter
				set: (px) =>
				{
					Object.getOwnPropertyDescriptor(
						HTMLInputElement.prototype, "value")!
						.set!.call(input, String(px));
					input.dispatchEvent(
						new Event("input", { bubbles: true }));
					input.dispatchEvent(
						new Event("change", { bubbles: true }));
				},
			};
		},
		set_var: (name, px) =>
			document.documentElement.style.setProperty(name, `${px}px`),
		save_size: (name, px) =>
			localStorage.setItem(`${owner_id}:${name}`, String(px)),
		hud_up: inputs.hud_up,
		block_pointer: inputs.block_pointer,
		before_place: inputs.before_place,
	};
}
