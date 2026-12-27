# Media cleanup

The cleanup finds what nobody watches any more. **It is off by default, and in this version it only runs dry: nothing is deleted.**

It needs a [media server](../configuration.md#media-servers). Jellyfin is supported.

## Rules

- **Days since the last playback**, by any user. Something started counts as played.
- **Never played files** are listed only if you set a delay since they were added; 0 keeps them all.
- **Series** are judged season by season, or as a whole. Season by season, the season someone is watching and the following ones are kept.
- **Favourites** are kept: the heart on the page of a movie or series in Unifiarr, and the favourites of every Jellyfin user. You can turn this protection off.
- **Tags and collections** you name are kept.

Titles are matched on their TMDB, TVDB or IMDb identifiers, never on their names.

## When in doubt, nothing is judged

- A title Jellyfin does not know, or a season with fewer episodes there than files, is kept.
- If an instance or Jellyfin cannot be read whole, or nothing was ever played, the dry run lists nothing.
