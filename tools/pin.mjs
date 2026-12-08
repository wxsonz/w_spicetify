// Pin what the loaded extension produces in the running Spotify (PROOF-3), as plain text on stdout:
// every stylesheet it owns, every data-tui-* attribute it sets (and on what), its CSS variables (on <html>, and
// inline on any element), the shelf pictures' srcset / sizes, and what is left
// after `dispose`. Run before and after a change that should not change output; diff the two files.
//   node tools/pin.mjs > before.txt          (Spotify must run with --remote-debugging-port=9223)
// Time-varying values (pane status lines, the progress meters, the player's live colours) are left out.
const PORT = process.env.DEVTOOLS_PORT ?? 9223;
const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
const page = pages.find((p) => p.type === "page" && /xpui/.test(p.url));
if (!page) { console.error("pin: no Spotify xpui page on DevTools port", PORT); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let n = 0;
const call = (method, params) => new Promise((res) => {
	const id = ++n;
	const h = (m) => { const d = JSON.parse(m.data); if (d.id === id) { ws.removeEventListener("message", h); res(d); } };
	ws.addEventListener("message", h);
	ws.send(JSON.stringify({ id, method, params }));
});
const value = async (expression) => (await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;

const SNAP = `(() => {
	const out = [];
	const name = (e) => e.id ? "#" + e.id : e.getAttribute("data-testid") ? "[data-testid=" + e.getAttribute("data-testid") + "]"
		: e.getAttribute("aria-label") ? e.tagName.toLowerCase() + "[aria-label=" + e.getAttribute("aria-label") + "]"
		: e.className && typeof e.className === "string" && e.className.split(" ").some((c) => c.startsWith("tui-"))
			? e.tagName.toLowerCase() + "." + e.className.split(" ").filter((c) => c.startsWith("tui-")).sort().join(".")
		: e.tagName.toLowerCase();
	for (const s of document.querySelectorAll("style[id^=tui-hud], style.tui-hud, head > style")) {
		if (!(s.id || "").startsWith("tui-hud")) continue;
		out.push("style " + s.id + " " + s.textContent.length);
		for (const line of s.textContent.split("\\n")) out.push("  " + line);
	}
	const attrs = [];
	for (const e of document.querySelectorAll("*")) {
		for (const a of e.attributes) {
			if (!a.name.startsWith("data-tui")) continue;
			attrs.push(name(e) + " " + a.name + "=" + (a.name === "data-tui-play" ? "~" : a.value));
		}
	}
	attrs.sort();
	out.push(...attrs.map((a) => "attr " + a));
	const vars = [...document.documentElement.style].filter((k) => k.startsWith("--tui")).sort();
	out.push(...vars.map((k) => "var " + k + " " + document.documentElement.style.getPropertyValue(k)));
	// inline --tui-* properties on other elements: the dither colours and images (gradients, the page ramp)
	const inl = [];
	for (const e of document.querySelectorAll("[style*='--tui']")) {
		if (e === document.documentElement) continue;
		for (const k of [...e.style].filter((k) => k.startsWith("--tui")).sort())
			inl.push(name(e) + " " + k + " " + e.style.getPropertyValue(k).slice(0, 200));
	}
	inl.sort();
	out.push(...inl.map((l) => "inline " + l));
	// the library shelf's pictures: which file each shows (srcset / sizes; the 640 px swap)
	const imgs = [...document.querySelectorAll("[role=row] img")].map((e) => "img " + (e.getAttribute("src") ?? "")
		+ " srcset=" + (e.getAttribute("srcset") ?? "-") + " sizes=" + (e.getAttribute("sizes") ?? "-"));
	imgs.sort();
	out.push(...imgs);
	const own = [...document.querySelectorAll("[class*=tui-]")].map((e) => name(e)).sort();
	out.push(...own.map((k) => "class " + k));
	return out.join("\\n");
})()`;

console.log(await value(SNAP));
if (process.argv.includes("--dispose")) {
	await value("window.__tuiHud?.dispose?.()");
	console.log("--- after dispose");
	console.log(await value(SNAP));
}
ws.close();
