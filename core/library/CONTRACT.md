# CONTRACT: core/library/

## Job
Turn what Spotify's library holds into the cards a strip of it shows: which ones, in
what order, each with its name, line, picture and page.

## Owns
Data (FLOW-4, one row per entry): `LIBRARY_KINDS` (the kinds a strip can be narrowed
to, and the item types of each), `LIBRARY_SORTS` (the orders), the word and the page of
each item type, and the Liked Songs item (Spotify's library does not list it).

## Publishes (only through `index.ts`)
- `t_library_item`: an item as read: `type`, `uri`, `name`, `image` (as Spotify names
  it: `https:`, `spotify:image:`, `spotify:mosaic:`, 300 px; or `""`), `by` (a
  playlist's owner, an album's artists, a show's publisher), `is_pinned`, `added_ms`.
- `t_library_card`: `uri`, `name`, `line`, `image`, `path` (its page in Spotify, or
  `null`).
- `t_library_pick`: `{ kind, sort, text }`: ids from the two tables, and a filter text.
- `LIBRARY_KINDS`, `LIBRARY_SORTS`: `{ id, label }` rows, the first the default.
- `library_items(raw) -> t_library_item[]`: Spotify's answer, checked (CODE-6).
- `library_cards(items, pick) -> t_library_card[]`.
- `library_after(rows, id) -> string`: the id after `id` in a table, around the end;
  the first for an id the table does not have.
- `library_is_playing(uri, context) -> boolean`: a card's `uri` is what plays.

## Uses
Nothing.

## Behaviours (one test each)
- **B1** `library_items` reads `{ items: [...] }`: each with a string `uri` and `name`
  becomes an item (its first picture's `url`; `by` from
  `owner.name`, the `artists`' names joined with ", ", or `publisher`; `addedAt` as
  ms, 0 when unreadable); any other entry is left out, any other answer is `[]`.
- **B2** `library_cards` puts Liked Songs first, unless the items have one of that type.
- **B3** A kind keeps only its types (`all`: every one); an unknown kind is `all`.
- **B4** A text keeps the cards whose name or `by` contains it, whatever the case and
  the spaces around it.
- **B5** `recents` (and an unknown sort) is the given order; `added`: newest `added_ms`
  first; `a-z`: by name; `creator`: by `by`, then name. Pinned items stay first, in
  the given order, in every sort.
- **B6** A card's `line` is its type's word, then " · " and `by` when there is one; an
  unknown type's word is the type. Its `path`: a playlist, album, artist or show's
  `/<type>/<id>`, a folder's `/folder/<id>`, Liked Songs' `/collection/tracks`, Your
  Episodes' `/collection/your-episodes`; an unknown type, or an id that is not
  letters and digits: `null`.
- **B7** `library_is_playing`: the same uri; Liked Songs also for a context
  `spotify:user:<name>:collection`; never for an empty context.
- **B8** `library_after` steps through a table and goes around.

## Rules here
- Pure: nothing is read or written but the arguments.

## Done when
- `node --test "tests/core/library/*.test.ts"` and `make check` pass.
