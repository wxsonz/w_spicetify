// core/images: a Spotify thumbnail URL -> the same picture at 640 px.

// small size prefix -> the 640 px prefix of the same kind of picture
const SIZES: readonly (readonly [string, string])[] = Object.freeze([
	// albums
	["ab67616d000011eb", "ab67616d0000b273"],
	["ab67616d00004851", "ab67616d0000b273"],
	["ab67616d00001e02", "ab67616d0000b273"],
	// playlists
	["ab67706f00009e8c", "ab67706f00000003"],
	["ab67706f00000002", "ab67706f00000003"],
	// artists
	["ab6761610000101f", "ab6761610000e5eb"],
	["ab676161000051f4", "ab6761610000e5eb"],
] as const);

// image/ or image: + a 16-hex size prefix (ab676... albums and artists,
// ab677... playlists) + a 24-hex picture id, at the end
const THUMB = /image[:/](ab67[67][0-9a-f]{11})([0-9a-f]{24})$/;

export function images_big_src(src: string): string | null
{
	const m = src.match(THUMB);
	const row = m && SIZES.find((r) => r[0] === m[1]);

	if (!m || !row)
		return null;
	return `https://i.scdn.co/image/${row[1]}${m[2]}`;
}
