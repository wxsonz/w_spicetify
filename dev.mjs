// Hot-load tui-hud.js into the running Spotify over DevTools (huewire launches it with
// --remote-debugging-port=9223); no `spicetify apply`, no restart. Gone again on Spotify reload.
//   node dev.mjs            build (npm run build), then load (or reload) build/tui-hud.js
//   node dev.mjs off        remove it
//   node dev.mjs shot F     screenshot to F (png)
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const PORT = process.env.DEVTOOLS_PORT ?? 9223;
const here = new URL(".", import.meta.url).pathname;
const [cmd = "load", arg] = process.argv.slice(2);

const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
const page = pages.find((p) => p.type === "page" && /xpui/.test(p.url));
if (!page) { console.error("no Spotify xpui page on DevTools port", PORT); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let n = 0;
const call = (method, params) => new Promise((res) => {
  const id = ++n;
  const h = (m) => { const d = JSON.parse(m.data); if (d.id === id) { ws.removeEventListener("message", h); res(d); } };
  ws.addEventListener("message", h);
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const r = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) { console.error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text); process.exitCode = 1; }
  return r.result?.result?.value;
};

if (cmd === "load") {
  execFileSync("npm", ["run", "-s", "build"], { cwd: here, stdio: ["ignore", "ignore", "inherit"] });
  await evaluate(readFileSync(`${here}build/tui-hud.js`, "utf8"));
  console.log("tui-hud loaded");
}
else if (cmd === "off") { await evaluate("window.__tuiHud?.dispose?.(); delete window.__tuiHud"); console.log("tui-hud removed"); }
else if (cmd === "shot") { const r = await call("Page.captureScreenshot", { format: "png" }); writeFileSync(arg ?? "shot.png", Buffer.from(r.result.data, "base64")); }
else if (cmd === "eval") console.log(JSON.stringify(await evaluate(arg), null, 1));
else { console.error("usage: node dev.mjs [load|off|shot FILE|eval EXPR]"); process.exitCode = 2; }
ws.close();
