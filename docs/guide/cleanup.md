# Media cleanup

The cleanup finds what nobody watches any more. **It is off by default, and nothing is deleted before you choose it and confirm.**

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

## Deleting

Run the dry run, tick titles, and confirm. **Deleting is irreversible unless Sonarr or Radarr has a recycle bin.**

- The rules are applied again first: what they no longer choose stays, and only the files they judged are removed.
- A title with anything in the queue of its instance is left alone.
- Before the files go, the title or season is unmonitored, so that nothing downloads it again. You can instead keep it monitored, or remove the title and keep import lists from adding it back.
- At most 10 titles at a time by default.
- Every deletion is logged, including the failed ones.
