// tests for core/images, one per contract behaviour (B1..B3)
import { test } from "node:test";
import assert from "node:assert/strict";
import { images_big_src } from "../../../core/images/index.ts";

const ID = "2c76063d164c3f214572915d".padEnd(40, "0");
const CDN = "https://i.scdn.co/image/";

test("B2 unknown prefix, bad id, trailing text or no image: null", () =>
{
	assert.equal(images_big_src(`${CDN}ab67616d0000ffff${ID}`), null);
	assert.equal(images_big_src(`${CDN}ab67616d00004851${ID.slice(1)}`),
		null);
	assert.equal(images_big_src(`${CDN}ab67616d00004851${ID}?x=1`), null);
	assert.equal(images_big_src(`${CDN}ab67616d00004851${ID}`.toUpperCase()),
		null);
	assert.equal(images_big_src(`ab67616d00004851${ID}`), null);
	assert.equal(images_big_src(""), null);
});

test("B1 a known thumbnail gives its 640 px URL", () =>
{
	const rows: [string, string][] = [
		["ab67616d000011eb", "ab67616d0000b273"],
		["ab67616d00004851", "ab67616d0000b273"],
		["ab67616d00001e02", "ab67616d0000b273"],
		["ab6761610000101f", "ab6761610000e5eb"],
		["ab676161000051f4", "ab6761610000e5eb"],
	];
	for (const [small, big] of rows)
		assert.equal(images_big_src(`${CDN}${small}${ID}`),
			`${CDN}${big}${ID}`, small);
	assert.equal(images_big_src(`${CDN}ab67616d0000b273${ID}`), null,
		"already 640 px");
	// playlists (ab677...) are in the table but the pattern wants ab676:
	// today they are left alone (a known bug, kept as it was; B's report)
	assert.equal(images_big_src(`${CDN}ab67706f00009e8c${ID}`), null);
	assert.equal(images_big_src(`${CDN}ab67706f00000002${ID}`), null);
});

test("B3 spotify:image: URIs read like CDN URLs", () =>
{
	assert.equal(images_big_src(`spotify:image:ab67616d00004851${ID}`),
		`${CDN}ab67616d0000b273${ID}`);
});
