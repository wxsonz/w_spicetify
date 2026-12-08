// tests for core/images, one per contract behaviour (B1..B3)
// The URLs are real ones, copied from Spotify's page (PROOF-2: data from the
// world, not shaped to fit the code).
import { test } from "node:test";
import assert from "node:assert/strict";
import { images_big_src } from "../../../core/images/index.ts";

const CDN = "https://i.scdn.co/image/";
// [thumbnail as Spotify shows it, the 640 px URL]
const REAL: [string, string][] = [
	// album, 64 px
	[`${CDN}ab67616d000011ebc824c5521f324f2781255736`,
		`${CDN}ab67616d0000b273c824c5521f324f2781255736`],
	// artist, 160 px
	[`${CDN}ab6761610000101f3d51a339facd24ec1d3d7bf9`,
		`${CDN}ab6761610000e5eb3d51a339facd24ec1d3d7bf9`],
	// playlist, 60 px
	[`${CDN}ab67706f00009e8cd6e987f5eac610420e385ead`,
		`${CDN}ab67706f00000003d6e987f5eac610420e385ead`],
];

test("B2 unknown prefix, bad id, trailing text or no image: null", () =>
{
	// real srcs whose size the table doesn't list: album 300 px, a
	// playlist mosaic, a user picture, a podcast
	for (const src of [
		`${CDN}ab67616d0000e1a32c76063d164c3f214572915d`,
		"spotify:image:ab67706c0000dec58863cfcf7416209054c87d32",
		`${CDN}ab6775700000b8a8424e1a8dc74fa71a9b96094b`,
		`${CDN}ab67ba690000db9e7171599ad2db3b66b7ae8fd2`,
	])
		assert.equal(images_big_src(src), null, src);
	const album = REAL[0][0];
	assert.equal(images_big_src(album.slice(0, -1)), null, "23-hex id");
	assert.equal(images_big_src(`${album}0`), null, "25-hex id");
	assert.equal(images_big_src(`${album}?x=1`), null);
	assert.equal(images_big_src(album.toUpperCase()), null);
	assert.equal(images_big_src(album.slice(CDN.length)), null, "no image/");
	assert.equal(images_big_src(""), null);
});

test("B1 album, artist and playlist thumbnails give their 640 px URL", () =>
{
	for (const [small, big] of REAL)
		assert.equal(images_big_src(small), big, small);
	assert.equal(
		images_big_src(`${CDN}ab67616d0000b273c824c5521f324f2781255736`),
		null, "already 640 px");
});

test("B3 spotify:image: URIs read like CDN URLs", () =>
{
	const id = "9438837726e3fcdb123fffc3";
	assert.equal(images_big_src(`spotify:image:ab67616d000011eb${id}`),
		`${CDN}ab67616d0000b273${id}`);
});
