# BFF API

Every route but the health check and the sign-in ones needs a session cookie. Requests that change something are refused when they come from another site. Errors are `{"error":"code"}`.

| Route                              | Description                                                       |
| ---------------------------------- | ----------------------------------------------------------------- |
| `GET /api/health`                  | The server is up                                                  |
| `GET /api/auth/session`            | `{setupRequired, user, oidc}`                                     |
| `POST /api/auth/setup`             | Creates the first account: `{code, username, password}`           |
| `POST /api/auth/login`             | `{username, password}`                                            |
| `POST /api/auth/logout`            | Closes the session                                                |
| `GET /api/auth/oidc/login`         | Redirects to the single sign-on provider                          |
| `GET /api/auth/oidc/callback`      | Return from the provider                                          |
| `GET /api/connections`             | The servers, without their keys                                   |
| `POST /api/connections`            | Adds `{type, name, url, apiKey, sonarr?, radarr?}`                |
| `PUT /api/connections/{id}`        | Changes one; the key is needed again when the address changes     |
| `DELETE /api/connections/{id}`     | Removes one that was added from the interface                     |
| `POST /api/connections/test`       | Tries one without saving it                                       |
| `GET /api/bazarr/{id}/settings`    | Languages, profiles and providers of a Bazarr, secrets hidden     |
| `POST /api/bazarr/{id}/settings`   | Saves the parts sent                                              |
| `GET /api/mcp`                     | Whether the MCP server is on                                      |
| `POST /api/mcp`                    | Turns it on and answers a new token, shown only then              |
| `DELETE /api/mcp`                  | Turns it off                                                      |
| `PUT /api/mcp`                     | `{access}`: `read`, `write` or `delete`                           |
| `POST /mcp`                        | The MCP server, with `Authorization: Bearer <token>`              |
| `GET /api/instances`               | `{instances: [{id, name, type}]}`                                 |
| `/api/instances/{id}/api/…`        | Relays to the API of the instance, any method                     |
| `/api/instances/{id}/MediaCover/…` | Relays artwork                                                    |
| `GET /api/unified/health`          | State, version, API version and health warnings of every instance |
| `GET /api/unified/library`         | Series and movies of every instance, merged (see below)           |
| `GET /api/unified/calendar`        | `?start=&end=` (RFC 3339, 100 days at most), see below            |
| `GET /api/events`                  | WebSocket of real-time messages: `{instanceId, name, body}`       |

Images are the only answers a browser may keep (privately, for a year when their address carries a version).

## Library filters and automatic cleanup

| Route                                 | Description                                     |
| ------------------------------------- | ----------------------------------------------- |
| `GET`, `POST /api/filters`            | Lists and creates custom filters of the library |
| `PUT`, `DELETE /api/filters/{id}`     | Changes or deletes one                          |
| `GET /api/cleanup/pending`            | What the automatic cleanup lists or keeps       |
| `PUT /api/cleanup/pending`            | Keeps a listed title, or allows it again        |
| `POST /api/cleanup/run`               | Makes an automatic pass now                     |
| `GET /api/cleanup/notification`       | Tells whether a Discord webhook is set          |
| `PUT /api/cleanup/notification`       | Sets the webhook, or removes it when empty      |
| `POST /api/cleanup/notification/test` | Sends a test message                            |

## Library

`{titles, unavailable}`. A title is `{key, type, title, sortTitle, year, status, overview, genres, poster, copies}`, `type` being `series` or `movie`. The same series (TVDB identifier) or movie (TMDB identifier) on several instances is one title with several copies. A copy is `{instanceId, apiVersion, id, titleSlug, monitored, qualityProfileId, tags, added, sizeOnDisk, fileCount, expectedCount}`; `(instanceId, id)` identifies it. Instances that do not answer are listed in `unavailable` as `{instanceId, error}`, and the titles of the others are still returned.

## Calendar

`{entries, unavailable}`. An entry is `{key, type, date, title, release, seasonNumber, episodeNumber, episodeTitle, holders}`, `release` being `air`, `cinema`, `digital` or `physical`; a holder is `{instanceId, titleId, id, hasFile, monitored}`, `id` being the episode or the movie. Unmonitored entries are included.

## Secrets

Unifiarr adds the API key of the instance itself and never forwards cookies or credentials of the browser. In answers and real-time messages, API keys of the instances, passwords, passkeys and secret provider settings are replaced by `********`, the value the applications already use: writing it back keeps the stored secret.

The other pages of an instance, such as `initialize.json` or backup downloads, are not relayed.

## Real-time messages

Messages are those of the instance, plus `unifiarr/connection` with `{connected}` when the live connection to an instance opens or closes. A browser that cannot keep up is disconnected and should reconnect and reload.

## Search

`GET /api/unified/search?term=` looks titles up through every Sonarr and Radarr and answers `{results, unavailable}`. A result is a library title with `externalId` (TVDB or TMDB); `copies` lists the instances that already hold it.

## TRaSH Guides

For a Sonarr or Radarr instance:

| Route                                             | Description                                                           |
| ------------------------------------------------- | --------------------------------------------------------------------- |
| `GET /api/trash/{id}/profiles`                    | Profiles of the guides, what was applied, and when it can be restored |
| `POST /api/trash/{id}/profiles/{profile}/preview` | What applying would change: `{options}`, or `{}` for the last ones    |
| `POST /api/trash/{id}/profiles/{profile}/apply`   | Applies `{options, overwrite}`; `409` names what needs confirmation   |
| `POST /api/trash/{id}/rollback`                   | Restores what the last application replaced                           |

`options` is `{formats, scores, sizes, naming}`.

## Bazarr

`/api/instances/{id}` relays to a Bazarr only these routes, and answers `404` to the others: `GET api/movies`, `api/episodes`, their `wanted` lists and `api/providers/{movies,episodes}`; `PATCH api/movies`, `api/series` and the `subtitles` of movies and episodes; `POST api/providers/{movies,episodes}`; `DELETE` of subtitles.

## Cleanup

| Route                                               | Description                                                                       |
| --------------------------------------------------- | --------------------------------------------------------------------------------- |
| `GET /api/cleanup/rules`                            | The rules and the number of media servers                                         |
| `PUT /api/cleanup/rules`                            | Saves the rules                                                                   |
| `GET /api/cleanup/preview`                          | Dry run: the candidates and their size. `409` or `502` when nothing can be judged |
| `POST /api/cleanup/delete`                          | Deletes `{items: [{instanceId, id, season?}]}` among the candidates               |
| `GET /api/cleanup/log`                              | The latest 200 deletions                                                          |
| `GET /api/favourites`                               | Hearted titles, as `{type, externalId}`                                           |
| `PUT`, `DELETE /api/favourites/{type}/{externalId}` | Hearts or unhearts: TMDB id of a movie, TVDB id of a series                       |
