// tests for sys/sheet, one per contract behaviour (B1..B3), on a fake canvas,
// storage and page (PROOF-9)
import { test } from "node:test";
import assert from "node:assert/strict";
import { sheet_make } from "../../../sys/sheet/index.ts";
import { sheet_css, sheet_glyphs, sheet_glyph_key }
	from "../../../core/sheet/index.ts";
import { breaker_make } from "../../../sys/breaker/index.ts";
import { fake_breaker_world } from "../fake_world.ts";

const OPTS = { id: "tui-hud", dot_px: 2, dissolve_ms: 180 };

function rig(saved: Record<string, string> = {})
{
	const brk = breaker_make(fake_breaker_world().world, () => undefined);
	const page = { texts: [] as string[], measured: [] as string[] };
	const sheet = sheet_make(brk,
	{
		measure: (cp, px) =>
		{
			page.measured.push(sheet_glyph_key(cp, px));
			return `${cp}px ${px}px`;
		},
		load_size: (name) => saved[name] ?? null,
		add_style: (text) =>
		{
			page.texts.push(text);
			return () => void page.texts.splice(0);
		},
	}, OPTS);
	return { sheet, page };
}

// what the text should be for these sizes
function expected(h: number, w: number, pw: number): string
{
	return sheet_css({ ...OPTS, hud_h_px: h, hud_w_px: w, player_w_px: pw,
		shifts: new Map(sheet_glyphs().map((g) =>
			[sheet_glyph_key(g.codepoint, g.size_px),
				`${g.codepoint}px ${g.size_px}px`])) });
}

test("B1 every glyph is measured once and its shift written", () =>
{
	const r = rig({ h: "250", w: "500", pw: "300" });
	assert.equal(r.page.measured.length, sheet_glyphs().length);
	assert.equal(new Set(r.page.measured).size, sheet_glyphs().length);
	assert.deepEqual(r.page.texts, [expected(250, 500, 300)]);
});

test("B2 a bad saved size falls back", () =>
{
	for (const bad of ["", "abc", "0", "-5", "Infinity", "NaN"])
	{
		const r = rig({ h: bad, w: bad, pw: bad });
		assert.equal(r.page.texts[0], expected(200, 420, 380), bad);
	}
	assert.equal(rig().page.texts[0], expected(200, 420, 380));
});

test("B3 dispose removes the element", () =>
{
	const r = rig();
	r.sheet.dispose();
	assert.deepEqual(r.page.texts, []);
});
