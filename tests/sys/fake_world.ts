// a fake breaker world for the sys/ tests: nothing runs until the test
// fires it, and the clock moves only when the test says (PROOF-9)
import type { t_breaker_world, t_handle } from "../../sys/breaker/index.ts";

export type t_job = { fn: () => void; ms: number; kind: string };

export type t_fake_world =
{
	world: t_breaker_world;
	now: { ms: number };
	jobs: Map<t_handle, t_job>;
	cleared: t_handle[];
	reports: string[];
	// run one job (a timeout or frame is gone after; an interval stays)
	fire: (h: t_handle) => void;
	// run every job pending now, once each
	fire_all: () => void;
};

export function fake_breaker_world(): t_fake_world
{
	const now = { ms: 0 };
	const jobs = new Map<t_handle, t_job>();
	const cleared: t_handle[] = [];
	const reports: string[] = [];
	let next = 1;
	const add = (kind: string) => (fn: () => void, ms = 0): t_handle =>
	{
		jobs.set(next, { fn, ms, kind });
		return next++;
	};
	const drop = (h: t_handle): void =>
	{
		cleared.push(h);
		jobs.delete(h);
	};
	const fire = (h: t_handle): void =>
	{
		const job = jobs.get(h);
		if (!job)
			return;
		if (job.kind !== "interval")
			jobs.delete(h);
		job.fn();
	};
	const world: t_breaker_world =
	{
		now_ms: () => now.ms,
		set_timeout: add("timeout"),
		clear_timeout: drop,
		set_interval: add("interval"),
		clear_interval: drop,
		request_frame: (fn) => add("frame")(fn),
		cancel_frame: drop,
		report: (m, e) => reports.push(e === undefined ? m : `${m} | ${e}`),
	};
	const fire_all = (): void =>
	{
		for (const h of [...jobs.keys()])
			fire(h);
	};
	return { world, now, jobs, cleared, reports, fire, fire_all };
}
