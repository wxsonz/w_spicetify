// tests for core/library, one per contract behaviour (B1..B8)
// The items are real ones, as Spotify's library answered (PROOF-2: data from
// the world, not shaped to fit the code), cut to the fields that are read
// plus a few that are not.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	LIBRARY_KINDS, LIBRARY_SORTS, library_items, library_cards,
	library_after, library_is_playing,
} from "../../../core/library/index.ts";
import type { t_library_pick } from "../../../core/library/index.ts";

const CDN = "https://i.scdn.co/image/";
const REAL =
{
	limit: 500,
	offset: 0,
	items: [
		{ type: "your-episodes",
			uri: "spotify:playlist:37i9dQZF1FgnTBfUlzkeKt",
			name: "Your Episodes", pinned: true, canPin: 0,
			images: [{ url: "https://misc.spotifycdn.com/your-episodes/"
				+ "SE-300.png", width: 300, height: 300 }],
			addedAt: "2026-07-13T14:03:27.000Z" },
		{ type: "artist", uri: "spotify:artist:7rT2Rg0fVfv3h3OxKG94yp",
			name: "Dustvoxx", pinned: false,
			images: [{ url: `${CDN}ab67616100005174ddb68f71b18431ba9da090b4`,
				width: 300, height: 300 }],
			addedAt: "2021-12-03T05:09:12.000Z" },
		{ type: "playlist", uri: "spotify:playlist:37i9dQZF1EP6YuccBxUcC1",
			name: "kawaii future bass japanese edm monday afternoon",
			pinned: false, images: [{ url: "https://daylist.spotifycdn.com/"
				+ "playlist-covers-mix/en/afternoon_default.jpg",
			width: 300, height: 300 }],
			owner: { type: "user", name: "Spotify",
				uri: "spotify:user:spotify" },
			addedAt: "2026-08-17T18:05:52.000Z" },
		{ type: "album", name: "Food and Musik -Japanese Food-",
			artists: [{ type: "artist", name: "Sakuzyo",
				uri: "spotify:artist:53BVcGSlpWPF7iYsSN0Oe1" }],
			images: [{ url: `${CDN}ab67616d00001e0216f7a3afa2dda76cb80b336c`,
				width: 300, height: 300 }],
			uri: "spotify:album:0kgt7ngWR07IwPTKdqweZT", pinned: false,
			addedAt: "2023-08-07T15:35:16.000Z" },
		{ type: "show", uri: "spotify:show:79CkJF3UJTHFV8Dse3Oy0P",
			name: "Huberman Lab", pinned: false, publisher: "Scicomm Media",
			images: [{ url: `${CDN}ab67656300005f1f66aed32f8066a72781b3b12a`,
				width: 300, height: 300 }],
			addedAt: "2023-08-23T13:20:50.000Z", lastPlayedAt: null },
	],
};
const ALL: t_library_pick = { kind: "all", sort: "recents", text: "" };
const LIKED = "spotify:collection:tracks";

const names = (pick: Partial<t_library_pick>, raw: unknown = REAL)
: string[] =>
	library_cards(library_items(raw), { ...ALL, ...pick })
		.map((card) => card.name);

test("B1 an answer's entries with a uri and a name become items", () =>
{
	const items = library_items(REAL);

	assert.equal(items.length, 5);
	assert.deepEqual(items[3], {
		type: "album",
		uri: "spotify:album:0kgt7ngWR07IwPTKdqweZT",
		name: "Food and Musik -Japanese Food-",
		image: `${CDN}ab67616d00001e0216f7a3afa2dda76cb80b336c`,
		by: "Sakuzyo",
		is_pinned: false,
		added_ms: Date.UTC(2023, 7, 7, 15, 35, 16),
	});
	assert.equal(items[2].by, "Spotify");
	assert.equal(items[4].by, "Scicomm Media");
	assert.equal(items[0].is_pinned, true);
	// two artists; no picture; an unreadable date
	const [odd] = library_items({ items: [{ type: "album", uri: "u",
		name: "n", artists: [{ name: "a" }, { name: "b" }, 7],
		addedAt: "soon" }] });

	assert.deepEqual([odd.by, odd.image, odd.added_ms], ["a, b", "", 0]);
	// entries that are no items, and answers that are no answer
	assert.deepEqual(library_items({ items: [null, 3, { uri: "u" },
		{ name: "n" }, { uri: 1, name: "n" }] }), []);
	for (const raw of [null, undefined, "x", [], {}, { items: "x" }])
		assert.deepEqual(library_items(raw), []);
});

test("B2 Liked Songs comes first, unless the items have one", () =>
{
	const cards = library_cards(library_items(REAL), ALL);

	assert.equal(cards.length, 6);
	assert.equal(cards[0].uri, LIKED);
	assert.equal(cards[0].path, "/collection/tracks");
	const own = { items: [...REAL.items,
		{ type: "liked-songs", uri: "spotify:x:y", name: "Mine" }] };

	assert.equal(names({}, own).filter((n) => /Liked|Mine/.test(n))
		.join(), "Mine");
});

test("B3 a kind keeps only its types", () =>
{
	assert.deepEqual(names({ kind: "album" }),
		["Food and Musik -Japanese Food-"]);
	assert.deepEqual(names({ kind: "playlist" }), ["Liked Songs",
		"kawaii future bass japanese edm monday afternoon"]);
	assert.deepEqual(names({ kind: "show" }),
		["Your Episodes", "Huberman Lab"]);
	assert.deepEqual(names({ kind: "artist" }), ["Dustvoxx"]);
	assert.equal(names({ kind: "all" }).length, 6);
	assert.equal(names({ kind: "nope" }).length, 6);
});

test("B4 a text keeps the cards whose name or maker contains it", () =>
{
	assert.deepEqual(names({ text: "  DUST " }), ["Dustvoxx"]);
	assert.deepEqual(names({ text: "sakuzyo" }),
		["Food and Musik -Japanese Food-"]);
	assert.deepEqual(names({ text: "zzz" }), []);
	assert.equal(names({ text: "   " }).length, 6);
});

test("B5 the orders; pinned ones stay first", () =>
{
	const given = ["Liked Songs", "Your Episodes", "Dustvoxx",
		"kawaii future bass japanese edm monday afternoon",
		"Food and Musik -Japanese Food-", "Huberman Lab"];

	assert.deepEqual(names({ sort: "recents" }), given);
	assert.deepEqual(names({ sort: "nope" }), given);
	assert.deepEqual(names({ sort: "added" }), ["Liked Songs",
		"Your Episodes",
		"kawaii future bass japanese edm monday afternoon", "Huberman Lab",
		"Food and Musik -Japanese Food-", "Dustvoxx"]);
	assert.deepEqual(names({ sort: "a-z" }), ["Liked Songs",
		"Your Episodes", "Dustvoxx", "Food and Musik -Japanese Food-",
		"Huberman Lab", "kawaii future bass japanese edm monday afternoon"]);
	// by maker ("" first), then by name
	assert.deepEqual(names({ sort: "creator" }), ["Liked Songs",
		"Your Episodes", "Dustvoxx", "Food and Musik -Japanese Food-",
		"Huberman Lab", "kawaii future bass japanese edm monday afternoon"]);
	// (above, that is the a-z order too: here it is not)
	const two = { items: [
		{ type: "album", uri: "spotify:album:1", name: "a",
			artists: [{ name: "z" }] },
		{ type: "album", uri: "spotify:album:2", name: "c",
			artists: [{ name: "y" }] },
		{ type: "album", uri: "spotify:album:3", name: "b",
			artists: [{ name: "y" }] },
	] };

	assert.deepEqual(names({ sort: "creator" }, two).slice(1),
		["b", "c", "a"]);
	assert.deepEqual(names({ sort: "a-z" }, two).slice(1), ["a", "b", "c"]);
	assert.deepEqual(LIBRARY_SORTS.map((row) => row.id),
		["recents", "added", "a-z", "creator"]);
});

test("B6 a card's line and page", () =>
{
	const cards = library_cards(library_items(REAL), ALL);
	const of = (name: string) => cards.find((c) => c.name === name);

	assert.deepEqual(cards.map((c) => [c.line, c.path]), [
		["playlist", "/collection/tracks"],
		["episodes", "/collection/your-episodes"],
		["artist", "/artist/7rT2Rg0fVfv3h3OxKG94yp"],
		["playlist · Spotify", "/playlist/37i9dQZF1EP6YuccBxUcC1"],
		["album · Sakuzyo", "/album/0kgt7ngWR07IwPTKdqweZT"],
		["podcast · Scicomm Media", "/show/79CkJF3UJTHFV8Dse3Oy0P"],
	]);
	assert.equal(of("Dustvoxx")?.uri, "spotify:artist:7rT2Rg0fVfv3h3OxKG94yp");
	assert.equal(of("Dustvoxx")?.image,
		`${CDN}ab67616100005174ddb68f71b18431ba9da090b4`);
	const odd = library_cards(library_items({ items: [
		{ type: "folder", uri: "spotify:user:someone:folder:0a1b2c3d4e5f",
			name: "f" },
		{ type: "concert", uri: "spotify:concert:abc", name: "c" },
		{ type: "album", uri: "spotify:album:../x", name: "a" },
	] }), ALL).slice(1);

	assert.deepEqual(odd.map((c) => [c.line, c.path]), [
		["folder", "/folder/0a1b2c3d4e5f"],
		["concert", null],
		["album", null],
	]);
});

test("B7 a card's uri is what plays", () =>
{
	const album = "spotify:album:0kgt7ngWR07IwPTKdqweZT";

	assert.equal(library_is_playing(album, album), true);
	assert.equal(library_is_playing(album, "spotify:album:other"), false);
	assert.equal(library_is_playing(LIKED, "spotify:user:someone:collection"),
		true);
	assert.equal(library_is_playing(LIKED, LIKED), true);
	assert.equal(library_is_playing(album, "spotify:user:someone:collection"),
		false);
	assert.equal(library_is_playing("", ""), false);
});

test("B8 the id after one in a table, around the end", () =>
{
	const ids = LIBRARY_KINDS.map((row) => row.id);
	const seen = [ids[0]];

	for (let n = 0; n < ids.length; n++)
		seen.push(library_after(LIBRARY_KINDS, seen[n]));
	assert.deepEqual(seen, [...ids, ids[0]]);
	assert.equal(library_after(LIBRARY_SORTS, "nope"), "recents");
});
