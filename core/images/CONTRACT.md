# CONTRACT: core/images/

## Job
Turn a Spotify thumbnail URL into the URL of the same picture at 640 px.

## Owns
`SIZES`: the table of small size prefixes and the 640 px prefix each maps to (data,
FLOW-4: one row per prefix).

## Publishes (only through `index.ts`)
- `images_big_src(src) -> string | null`: `https://i.scdn.co/image/<640 px prefix><id>`
  for a thumbnail the table knows, else `null`.

## Uses
Nothing.

## Behaviours (one test each)
- **B1** When `src` ends in `image/` or `image:` + a 16-hex size prefix the table knows +
  a 24-hex picture id (Spotify's ids are 40 hex in all), then the 640 px URL of that id:
  albums, artists and playlists.
- **B2** An unknown prefix (other sizes, mosaics, user pictures), an id that is not 24
  hex, anything after the id, or no `image/` / `image:` at all: `null`.
- **B3** `spotify:image:` URIs and `https://i.scdn.co/image/` URLs give the same answer.

## Rules here
- Pure: the shell sets `srcset` / `sizes` on the `<img>`.

## Done when
- `node --test "tests/core/images/*.test.ts"` and `make check` pass.
