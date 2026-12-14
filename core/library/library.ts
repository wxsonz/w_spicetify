// core/library: what Spotify's library holds -> the cards a strip of it
// shows: which ones, in what order, each with its name, line, picture and
// page.

export type t_library_item =
{
	type: string;
	uri: string;
	name: string;
	// as Spotify names it (https:, spotify:image:, spotify:mosaic:), or ""
	image: string;
	// a playlist's owner, an album's artists, a show's publisher
	by: string;
	is_pinned: boolean;
	added_ms: number;
};

export type t_library_card =
{
	uri: string;
	name: string;
	line: string;
	image: string;
	// its page in Spotify
	path: string | null;
};

export type t_library_pick =
{
	kind: string;
	sort: string;
	text: string;
};

type t_row = { id: string; label: string };
type t_kind = t_row & { types: readonly string[] };

// the kinds a strip can be narrowed to (no types: every one)
export const LIBRARY_KINDS: readonly t_kind[] = Object.freeze([
	{ id: "all", label: "all", types: [] },
	{ id: "playlist", label: "playlists",
		types: ["playlist", "folder", "liked-songs"] },
	{ id: "album", label: "albums", types: ["album"] },
	{ id: "artist", label: "artists", types: ["artist"] },
	{ id: "show", label: "podcasts", types: ["show", "your-episodes"] },
]);

// the orders; `recents` is the one Spotify gives the items in
export const LIBRARY_SORTS: readonly t_row[] = Object.freeze([
	{ id: "recents", label: "recents" },
	{ id: "added", label: "added" },
	{ id: "a-z", label: "a-z" },
	{ id: "creator", label: "creator" },
]);

// an item type's word in a card's line, and its page: `page` + the uri's
// last part, or `page` alone when it has no "$"
const TYPES: Readonly<Record<string, { word: string; page: string }>> =
	Object.freeze({
		playlist: { word: "playlist", page: "/playlist/$" },
		album: { word: "album", page: "/album/$" },
		artist: { word: "artist", page: "/artist/$" },
		show: { word: "podcast", page: "/show/$" },
		folder: { word: "folder", page: "/folder/$" },
		"liked-songs": { word: "playlist", page: "/collection/tracks" },
		"your-episodes":
			{ word: "episodes", page: "/collection/your-episodes" },
	});

const LIKED_URI = "spotify:collection:tracks";
// Spotify's library does not list it: its own list adds it, first
const LIKED: t_library_item = Object.freeze({
	type: "liked-songs",
	uri: LIKED_URI,
	name: "Liked Songs",
	image: "https://misc.scdn.co/liked-songs/liked-songs-300.png",
	by: "",
	is_pinned: true,
	added_ms: 0,
});
// what plays when Liked Songs does
const LIKED_CONTEXT = /^spotify:user:[^:]+:collection$/;
const ID = /^[A-Za-z0-9]+$/;

const is_record = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v !== null;

const text_of = (v: unknown): string => typeof v === "string" ? v : "";

// who made it, from whichever field its type has
function by_of(raw: Record<string, unknown>): string
{
	if (is_record(raw.owner))
		return text_of(raw.owner.name);
	if (Array.isArray(raw.artists))
	{
		return raw.artists
			.map((a: unknown) => is_record(a) ? text_of(a.name) : "")
			.filter((name) => name)
			.join(", ");
	}
	return text_of(raw.publisher);
}

function item_of(raw: unknown): t_library_item | null
{
	if (!is_record(raw) || !text_of(raw.uri) || !text_of(raw.name))
		return null;
	const first: unknown = Array.isArray(raw.images) ? raw.images[0] : null;
	const image = is_record(first) ? first : {};
	const added = Date.parse(text_of(raw.addedAt));
	const added_ms = Number.isNaN(added) ? 0 : added;

	return {
		type: text_of(raw.type),
		uri: text_of(raw.uri),
		name: text_of(raw.name),
		image: text_of(image.url),
		by: by_of(raw),
		is_pinned: raw.pinned === true,
		added_ms,
	};
}

// Spotify's answer to "the library's contents", checked where it comes in
export function library_items(raw: unknown): t_library_item[]
{
	if (!is_record(raw) || !Array.isArray(raw.items))
		return [];
	return raw.items.map(item_of).filter((item) => item !== null);
}

function card_of(item: t_library_item): t_library_card
{
	const type = TYPES[item.type];
	const id = item.uri.split(":").pop() ?? "";
	const word = type?.word ?? item.type;
	const line = item.by ? `${word} · ${item.by}` : word;
	let path: string | null = null;

	if (type && !type.page.includes("$"))
		path = type.page;
	else if (type && ID.test(id))
		path = type.page.replace("$", id);
	return {
		uri: item.uri,
		name: item.name,
		line,
		image: item.image,
		path,
	};
}

const by_name = (a: t_library_item, b: t_library_item): number =>
	a.name.localeCompare(b.name);

// each order as a comparison; `recents` has none: it is the given order
const ORDERS: Readonly<Record<string,
	(a: t_library_item, b: t_library_item) => number>> = Object.freeze({
	added: (a, b) => b.added_ms - a.added_ms,
	"a-z": by_name,
	creator: (a, b) => a.by.localeCompare(b.by) || by_name(a, b),
});

export function library_cards(items: readonly t_library_item[],
	pick: t_library_pick): t_library_card[]
{
	/* 1. Liked Songs first, as Spotify's own list has it */
	const all = items.some((item) => item.type === LIKED.type)
		? [...items] : [LIKED, ...items];
	/* 2. the kind and the text */
	const types = LIBRARY_KINDS.find((k) => k.id === pick.kind)?.types ?? [];
	const text = pick.text.trim().toLocaleLowerCase();
	const kept = all.filter((item) =>
		(!types.length || types.includes(item.type))
		&& (!text || item.name.toLocaleLowerCase().includes(text)
			|| item.by.toLocaleLowerCase().includes(text)));
	/* 3. the order: the pinned ones stay first, as given (the sort is
	   stable, so equal ones keep the given order too) */
	const order = ORDERS[pick.sort];
	const pinned = kept.filter((item) => item.is_pinned);
	const rest = kept.filter((item) => !item.is_pinned);

	if (order)
		rest.sort(order);
	return [...pinned, ...rest].map(card_of);
}

// the id after `id` in a table, around the end
export function library_after(rows: readonly { id: string }[], id: string)
	: string
{
	const at = rows.findIndex((row) => row.id === id);

	return rows[(at + 1) % rows.length]?.id ?? "";
}

export function library_is_playing(uri: string, context: string): boolean
{
	if (!context)
		return false;
	return uri === context
		|| (uri === LIKED_URI && LIKED_CONTEXT.test(context));
}
