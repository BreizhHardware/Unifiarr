# Feature parity

Screens and actions of the original interfaces, with the endpoint behind each. Inventoried from the frontends of Sonarr v4.0.20.3014, Radarr v7.1.2.11103 and Prowlarr v3.2.1.5871.

Endpoints are relative to `/api/v3` (Sonarr, Radarr) or `/api/v1` (Prowlarr). Apps: **S** Sonarr, **R** Radarr, **P** Prowlarr.

Tick a line only once it is implemented **and tested**.

Three lines stay open. Saved custom filters are not built. Unifiarr has its own translations, so it does not read `/localization`. Backups can be listed and deleted but not downloaded: they hold the keys and passwords of the instance.

## Shell (all screens)

| Done | Apps | Screen or action                                              | Endpoint                                                |
| ---- | ---- | ------------------------------------------------------------- | ------------------------------------------------------- |
| [x]  | SRP  | Sidebar, header, health and queue badges                      | GET /system/status, GET /health, GET /queue/status (SR) |
| [x]  | SRP  | Global search box (library titles; indexer names in Prowlarr) | client side                                             |
| [x]  | SRP  | Restart and shutdown                                          | POST /system/restart, POST /system/shutdown             |
| [x]  | SRP  | Keyboard shortcuts help, pending changes prompt               | client side                                             |
| [ ]  | SRP  | Saved custom filters: list, add, edit, delete                 | GET, POST /customFilter, PUT, DELETE /customFilter/{id} |
| [x]  | SRP  | Background commands: list, start, cancel                      | GET, POST /command, DELETE /command/{id}                |
| [ ]  | SRP  | UI translations                                               | GET /localization                                       |
| [x]  | SRP  | Real-time updates                                             | SignalR /signalr/messages                               |

## Library (`/`)

| Done | Apps | Screen or action                                                                         | Endpoint                                            |
| ---- | ---- | ---------------------------------------------------------------------------------------- | --------------------------------------------------- |
| [x]  | S    | List series                                                                              | GET /series                                         |
| [x]  | R    | List movies                                                                              | GET /movie                                          |
| [x]  | SR   | Poster, overview and table views; display and column options                             | client side                                         |
| [x]  | SR   | Sort, filter, jump bar                                                                   | client side                                         |
| [x]  | S    | Toggle series monitoring                                                                 | PUT /series/{id}                                    |
| [x]  | R    | Toggle movie monitoring                                                                  | PUT /movie/{id}                                     |
| [x]  | SR   | Bulk edit: monitoring, quality profile, root folder (with or without moving files), tags | PUT /series/editor (S), PUT /movie/editor (R)       |
| [x]  | SR   | Bulk delete, optionally with files and import exclusion                                  | DELETE /series/editor (S), DELETE /movie/editor (R) |
| [x]  | S    | Bulk season monitoring                                                                   | POST /seasonPass                                    |
| [x]  | SR   | Bulk rename files                                                                        | POST /command `RenameSeries` (S), `RenameMovie` (R) |
| [x]  | S    | Update all / selected series                                                             | POST /command `RefreshSeries`                       |
| [x]  | R    | Update all / selected movies                                                             | POST /command `RefreshMovie`                        |
| [x]  | SR   | RSS sync                                                                                 | POST /command `RssSync`                             |

## Series details (`/series/:titleSlug`)

| Done | Apps | Screen or action                                                            | Endpoint                                                                  |
| ---- | ---- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [x]  | S    | Series details, seasons, episodes, episode files                            | GET /series, GET /episode, GET /episodeFile                               |
| [x]  | S    | Toggle series, season or episode monitoring                                 | PUT /series/{id}, PUT /episode/monitor                                    |
| [x]  | S    | Refresh and scan                                                            | POST /command `RefreshSeries`                                             |
| [x]  | S    | Automatic search: series, season, episodes                                  | POST /command `SeriesSearch`, `SeasonSearch`, `EpisodeSearch`             |
| [x]  | S    | Interactive search (season, episode) and grab                               | GET /release, POST /release                                               |
| [x]  | S    | Preview rename and rename                                                   | GET /rename, POST /command `RenameFiles`                                  |
| [x]  | S    | Manage episode files: edit quality, languages, release group, flags; delete | PUT /episodeFile/bulk, DELETE /episodeFile/{id}, DELETE /episodeFile/bulk |
| [x]  | S    | History of series, season, episode; mark as failed                          | GET /history/series, GET /history, POST /history/failed/{id}              |
| [x]  | S    | Edit series, move folder                                                    | PUT /series/{id}, GET /series/{id}/folder                                 |
| [x]  | S    | Delete series                                                               | DELETE /series/{id}                                                       |
| [x]  | S    | Expand or collapse seasons, episode details modal                           | client side                                                               |

## Movie details (`/movie/:titleSlug`)

| Done | Apps | Screen or action                                                             | Endpoint                                                            |
| ---- | ---- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [x]  | R    | Movie details, files, extra files                                            | GET /movie, GET /movieFile, GET /extraFile                          |
| [x]  | R    | Cast and crew, alternative titles                                            | GET /credit, GET /alttitle                                          |
| [x]  | R    | Toggle monitoring                                                            | PUT /movie/{id}                                                     |
| [x]  | R    | Refresh and scan                                                             | POST /command `RefreshMovie`                                        |
| [x]  | R    | Automatic search                                                             | POST /command `MoviesSearch`                                        |
| [x]  | R    | Interactive search and grab                                                  | GET /release, POST /release                                         |
| [x]  | R    | Preview rename and rename                                                    | GET /rename, POST /command `RenameFiles`                            |
| [x]  | R    | Manage files: edit quality, languages, release group, edition, flags; delete | PUT /movieFile/bulk, DELETE /movieFile/{id}, DELETE /movieFile/bulk |
| [x]  | R    | History; mark as failed                                                      | GET /history/movie, POST /history/failed/{id}                       |
| [x]  | R    | Edit movie, move folder                                                      | PUT /movie/{id}, GET /movie/{id}/folder                             |
| [x]  | R    | Delete movie                                                                 | DELETE /movie/{id}                                                  |

## Add and import (`/add/*`)

| Done | Apps | Screen or action                                                | Endpoint                                                                                                       |
| ---- | ---- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| [x]  | S    | Search and add a series                                         | GET /series/lookup, POST /series                                                                               |
| [x]  | R    | Search and add a movie                                          | GET /movie/lookup, POST /movie                                                                                 |
| [x]  | SR   | Import an existing library (scan folder, match, import)         | GET /rootFolder/{id}, GET /series/lookup + POST /series/import (S), GET /movie/lookup + POST /movie/import (R) |
| [x]  | SR   | Root folders: list, add, remove; folder browser                 | GET, POST /rootFolder, DELETE /rootFolder/{id}, GET /filesystem                                                |
| [x]  | R    | Discover movies: recommendations, trending, popular, list items | GET /importlist/movie                                                                                          |
| [x]  | R    | Discover: add selected, exclude selected, refresh lists         | POST /importlist/movie, POST /exclusions/bulk, POST /command `ImportListSync`                                  |

## Collections (`/collections`)

| Done | Apps | Screen or action                               | Endpoint                              |
| ---- | ---- | ---------------------------------------------- | ------------------------------------- |
| [x]  | R    | List collections; views, sort, filter, options | GET /collection                       |
| [x]  | R    | Toggle monitoring, edit one or several         | PUT /collection/{id}, PUT /collection |
| [x]  | R    | Add a missing movie                            | POST /movie                           |
| [x]  | R    | Refresh collections                            | POST /command `RefreshCollections`    |

## Calendar (`/calendar`)

| Done | Apps | Screen or action                                                 | Endpoint                                  |
| ---- | ---- | ---------------------------------------------------------------- | ----------------------------------------- |
| [x]  | SR   | Agenda, day, week, month and forecast views; options and filters | GET /calendar                             |
| [x]  | SR   | iCal feed link                                                   | GET /feed/v3/calendar/{Sonarr,Radarr}.ics |
| [x]  | S    | Search for missing episodes in view                              | POST /command `EpisodeSearch`             |
| [x]  | R    | Search for missing movies in view                                | POST /command `MoviesSearch`              |
| [x]  | SR   | RSS sync                                                         | POST /command `RssSync`                   |

## Activity (`/activity/*`)

| Done | Apps | Screen or action                                                         | Endpoint                                                       |
| ---- | ---- | ------------------------------------------------------------------------ | -------------------------------------------------------------- |
| [x]  | SR   | Queue: list, sort, filter, columns                                       | GET /queue, GET /queue/details, GET /queue/status              |
| [x]  | SR   | Queue: grab pending items                                                | POST /queue/grab/{id}, POST /queue/grab/bulk                   |
| [x]  | SR   | Queue: remove (from client, blocklist, skip redownload, change category) | DELETE /queue/{id}, DELETE /queue/bulk                         |
| [x]  | SR   | Queue: refresh monitored downloads                                       | POST /command `RefreshMonitoredDownloads`                      |
| [x]  | SR   | History: list, filter, details, mark as failed                           | GET /history, POST /history/failed/{id}                        |
| [x]  | SR   | Blocklist: list, remove, remove selected                                 | GET /blocklist, DELETE /blocklist/{id}, DELETE /blocklist/bulk |
| [x]  | SR   | Blocklist: clear                                                         | POST /command `ClearBlocklist`                                 |

## Manual import (modal)

| Done | Apps | Screen or action                                                                               | Endpoint                                  |
| ---- | ---- | ---------------------------------------------------------------------------------------------- | ----------------------------------------- |
| [x]  | SR   | Choose a folder or download; favourite folders                                                 | GET /filesystem (favourites: client side) |
| [x]  | SR   | List candidates with rejections                                                                | GET /manualimport                         |
| [x]  | SR   | Reprocess after editing series/movie, season, episodes, quality, languages, group, type, flags | POST /manualimport                        |
| [x]  | SR   | Import (move or copy)                                                                          | POST /command `ManualImport`              |
| [x]  | S    | Scan downloaded episodes                                                                       | POST /command `DownloadedEpisodesScan`    |
| [x]  | R    | Scan downloaded movies                                                                         | POST /command `DownloadedMoviesScan`      |
| [x]  | SR   | Parse a release title (test parsing)                                                           | GET /parse                                |

## Wanted (`/wanted/*`)

| Done | Apps | Screen or action                              | Endpoint                                                             |
| ---- | ---- | --------------------------------------------- | -------------------------------------------------------------------- |
| [x]  | SR   | Missing: list, filter, toggle monitoring      | GET /wanted/missing, PUT /episode/monitor (S), PUT /movie/editor (R) |
| [x]  | SR   | Cutoff unmet: list, filter, toggle monitoring | GET /wanted/cutoff                                                   |
| [x]  | S    | Search selected / all missing                 | POST /command `EpisodeSearch`, `MissingEpisodeSearch`                |
| [x]  | S    | Search selected / all cutoff unmet            | POST /command `EpisodeSearch`, `CutoffUnmetEpisodeSearch`            |
| [x]  | R    | Search selected / all missing                 | POST /command `MoviesSearch`, `MissingMoviesSearch`                  |
| [x]  | R    | Search selected / all cutoff unmet            | POST /command `MoviesSearch`, `CutoffUnmetMoviesSearch`              |

## Prowlarr indexers (`/`, `/indexers/stats`)

| Done | Apps | Screen or action                                         | Endpoint                                |
| ---- | ---- | -------------------------------------------------------- | --------------------------------------- |
| [x]  | P    | List indexers                                            | GET /indexer                            |
| [x]  | P    | indexers: available implementations and presets          | GET /indexer/schema                     |
| [x]  | P    | indexers: add, edit, clone                               | POST /indexer, PUT /indexer/{id}        |
| [x]  | P    | indexers: delete                                         | DELETE /indexer/{id}                    |
| [x]  | P    | indexers: test                                           | POST /indexer/test                      |
| [x]  | P    | indexers: test all                                       | POST /indexer/testall                   |
| [x]  | P    | indexers: bulk edit and tags                             | PUT /indexer/bulk                       |
| [x]  | P    | indexers: bulk delete                                    | DELETE /indexer/bulk                    |
| [x]  | P    | Indexer info: details, categories, capabilities, history | GET /indexer/{id}, GET /history/indexer |
| [x]  | P    | Indexer status (failures)                                | GET /indexerStatus                      |
| [x]  | P    | Standard categories                                      | GET /indexer/categories                 |
| [x]  | P    | Sync indexers to applications                            | POST /command `ApplicationIndexerSync`  |
| [x]  | P    | Statistics with filters                                  | GET /indexerStats                       |

## Prowlarr search and history (`/search`, `/history`)

| Done | Apps | Screen or action                                   | Endpoint                        |
| ---- | ---- | -------------------------------------------------- | ------------------------------- |
| [x]  | P    | Manual search by query, indexers, categories, type | GET /search                     |
| [x]  | P    | Grab one or several releases; download links       | POST /search, POST /search/bulk |
| [x]  | P    | History: list, filter, details, repeat search      | GET /history                    |
| [x]  | P    | History: clear                                     | POST /command `ClearHistory`    |

## Settings: media management

| Done | Apps | Screen or action                | Endpoint                                                      |
| ---- | ---- | ------------------------------- | ------------------------------------------------------------- |
| [x]  | SR   | Media management: read and save | GET /config/mediamanagement, PUT /config/mediamanagement/{id} |
| [x]  | SR   | Naming: read and save           | GET /config/naming, PUT /config/naming/{id}                   |
| [x]  | SR   | Naming examples                 | GET /config/naming/examples                                   |
| [x]  | SR   | Root folders: list, add, remove | GET, POST /rootFolder, DELETE /rootFolder/{id}                |

## Settings: profiles and quality

| Done | Apps | Screen or action                                        | Endpoint                                              |
| ---- | ---- | ------------------------------------------------------- | ----------------------------------------------------- |
| [x]  | SR   | List quality profiles                                   | GET /qualityprofile                                   |
| [x]  | SR   | quality profiles: available implementations and presets | GET /qualityprofile/schema                            |
| [x]  | SR   | quality profiles: add, edit, clone                      | POST /qualityprofile, PUT /qualityprofile/{id}        |
| [x]  | SR   | quality profiles: delete                                | DELETE /qualityprofile/{id}                           |
| [x]  | SR   | List delay profiles                                     | GET /delayprofile                                     |
| [x]  | SR   | delay profiles: add, edit, clone                        | POST /delayprofile, PUT /delayprofile/{id}            |
| [x]  | SR   | delay profiles: delete                                  | DELETE /delayprofile/{id}                             |
| [x]  | SR   | List release profiles                                   | GET /releaseprofile                                   |
| [x]  | SR   | release profiles: add, edit, clone                      | POST /releaseprofile, PUT /releaseprofile/{id}        |
| [x]  | SR   | release profiles: delete                                | DELETE /releaseprofile/{id}                           |
| [x]  | SR   | Reorder delay profiles                                  | PUT /delayprofile/reorder/{id}                        |
| [x]  | SR   | Languages                                               | GET /language                                         |
| [x]  | SR   | Quality definitions: read, save                         | GET /qualitydefinition, PUT /qualitydefinition/update |
| [x]  | SR   | Reset quality definitions                               | POST /command `ResetQualityDefinitions`               |

## Settings: custom formats

| Done | Apps | Screen or action                                            | Endpoint                                   |
| ---- | ---- | ----------------------------------------------------------- | ------------------------------------------ |
| [x]  | SR   | List custom formats                                         | GET /customformat                          |
| [x]  | SR   | custom formats: available implementations and presets       | GET /customformat/schema                   |
| [x]  | SR   | custom formats: add, edit, clone                            | POST /customformat, PUT /customformat/{id} |
| [x]  | SR   | custom formats: delete                                      | DELETE /customformat/{id}                  |
| [x]  | SR   | custom formats: bulk edit and tags                          | PUT /customformat/bulk                     |
| [x]  | SR   | custom formats: bulk delete                                 | DELETE /customformat/bulk                  |
| [x]  | SR   | Import and export a custom format as JSON; clone conditions | client side, POST /customformat            |

## Settings: indexers

| Done | Apps | Screen or action                                       | Endpoint                                      |
| ---- | ---- | ------------------------------------------------------ | --------------------------------------------- |
| [x]  | SR   | List indexers                                          | GET /indexer                                  |
| [x]  | SR   | indexers: available implementations and presets        | GET /indexer/schema                           |
| [x]  | SR   | indexers: add, edit, clone                             | POST /indexer, PUT /indexer/{id}              |
| [x]  | SR   | indexers: delete                                       | DELETE /indexer/{id}                          |
| [x]  | SR   | indexers: test                                         | POST /indexer/test                            |
| [x]  | SR   | indexers: test all                                     | POST /indexer/testall                         |
| [x]  | SR   | indexers: bulk edit and tags                           | PUT /indexer/bulk                             |
| [x]  | SR   | indexers: bulk delete                                  | DELETE /indexer/bulk                          |
| [x]  | SR   | Indexer options: read and save                         | GET /config/indexer, PUT /config/indexer/{id} |
| [x]  | SR   | Indexer flags                                          | GET /indexerFlag                              |
| [x]  | P    | List indexer proxies                                   | GET /indexerProxy                             |
| [x]  | P    | indexer proxies: available implementations and presets | GET /indexerProxy/schema                      |
| [x]  | P    | indexer proxies: add, edit, clone                      | POST /indexerProxy, PUT /indexerProxy/{id}    |
| [x]  | P    | indexer proxies: delete                                | DELETE /indexerProxy/{id}                     |
| [x]  | P    | indexer proxies: test                                  | POST /indexerProxy/test                       |
| [x]  | P    | List sync profiles                                     | GET /appprofile                               |
| [x]  | P    | sync profiles: available implementations and presets   | GET /appprofile/schema                        |
| [x]  | P    | sync profiles: add, edit, clone                        | POST /appprofile, PUT /appprofile/{id}        |
| [x]  | P    | sync profiles: delete                                  | DELETE /appprofile/{id}                       |

## Settings: applications (Prowlarr)

| Done | Apps | Screen or action                                    | Endpoint                                   |
| ---- | ---- | --------------------------------------------------- | ------------------------------------------ |
| [x]  | P    | List applications                                   | GET /applications                          |
| [x]  | P    | applications: available implementations and presets | GET /applications/schema                   |
| [x]  | P    | applications: add, edit, clone                      | POST /applications, PUT /applications/{id} |
| [x]  | P    | applications: delete                                | DELETE /applications/{id}                  |
| [x]  | P    | applications: test                                  | POST /applications/test                    |
| [x]  | P    | applications: test all                              | POST /applications/testall                 |
| [x]  | P    | applications: bulk edit and tags                    | PUT /applications/bulk                     |
| [x]  | P    | applications: bulk delete                           | DELETE /applications/bulk                  |

## Settings: download clients

| Done | Apps | Screen or action                                        | Endpoint                                                    |
| ---- | ---- | ------------------------------------------------------- | ----------------------------------------------------------- |
| [x]  | SRP  | List download clients                                   | GET /downloadclient                                         |
| [x]  | SRP  | download clients: available implementations and presets | GET /downloadclient/schema                                  |
| [x]  | SRP  | download clients: add, edit, clone                      | POST /downloadclient, PUT /downloadclient/{id}              |
| [x]  | SRP  | download clients: delete                                | DELETE /downloadclient/{id}                                 |
| [x]  | SRP  | download clients: test                                  | POST /downloadclient/test                                   |
| [x]  | SRP  | download clients: test all                              | POST /downloadclient/testall                                |
| [x]  | SRP  | download clients: bulk edit and tags                    | PUT /downloadclient/bulk                                    |
| [x]  | SRP  | download clients: bulk delete                           | DELETE /downloadclient/bulk                                 |
| [x]  | SR   | Download client options: read and save                  | GET /config/downloadclient, PUT /config/downloadclient/{id} |
| [x]  | SR   | List remote path mappings                               | GET /remotepathmapping                                      |
| [x]  | SR   | remote path mappings: add, edit, clone                  | POST /remotepathmapping, PUT /remotepathmapping/{id}        |
| [x]  | SR   | remote path mappings: delete                            | DELETE /remotepathmapping/{id}                              |

## Settings: import lists

| Done | Apps | Screen or action                                             | Endpoint                                                                                                      |
| ---- | ---- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| [x]  | SR   | List import lists                                            | GET /importlist                                                                                               |
| [x]  | SR   | import lists: available implementations and presets          | GET /importlist/schema                                                                                        |
| [x]  | SR   | import lists: add, edit, clone                               | POST /importlist, PUT /importlist/{id}                                                                        |
| [x]  | SR   | import lists: delete                                         | DELETE /importlist/{id}                                                                                       |
| [x]  | SR   | import lists: test                                           | POST /importlist/test                                                                                         |
| [x]  | SR   | import lists: test all                                       | POST /importlist/testall                                                                                      |
| [x]  | SR   | import lists: bulk edit and tags                             | PUT /importlist/bulk                                                                                          |
| [x]  | SR   | import lists: bulk delete                                    | DELETE /importlist/bulk                                                                                       |
| [x]  | SR   | Import list options: read and save                           | GET /config/importlist, PUT /config/importlist/{id}                                                           |
| [x]  | S    | Import list exclusions: list, add, edit, delete, bulk delete | GET /importlistexclusion/paged, POST, PUT, DELETE /importlistexclusion/{id}, DELETE /importlistexclusion/bulk |
| [x]  | R    | Import list exclusions: list, add, edit, delete, bulk delete | GET /exclusions/paged, POST, PUT, DELETE /exclusions/{id}, DELETE /exclusions/bulk                            |

## Settings: connections, metadata, tags

| Done | Apps | Screen or action                                          | Endpoint                                          |
| ---- | ---- | --------------------------------------------------------- | ------------------------------------------------- |
| [x]  | SRP  | List connections                                          | GET /notification                                 |
| [x]  | SRP  | connections: available implementations and presets        | GET /notification/schema                          |
| [x]  | SRP  | connections: add, edit, clone                             | POST /notification, PUT /notification/{id}        |
| [x]  | SRP  | connections: delete                                       | DELETE /notification/{id}                         |
| [x]  | SRP  | connections: test                                         | POST /notification/test                           |
| [x]  | SR   | Metadata consumers: list, edit                            | GET /metadata, PUT /metadata/{id}                 |
| [x]  | R    | Metadata options (certification country): read and save   | GET /config/metadata, PUT /config/metadata/{id}   |
| [x]  | SRP  | Tags: list, add, delete, usage details                    | GET, POST /tag, DELETE /tag/{id}, GET /tag/detail |
| [x]  | SR   | List auto tagging rules                                   | GET /autoTagging                                  |
| [x]  | SR   | auto tagging rules: available implementations and presets | GET /autoTagging/schema                           |
| [x]  | SR   | auto tagging rules: add, edit, clone                      | POST /autoTagging, PUT /autoTagging/{id}          |
| [x]  | SR   | auto tagging rules: delete                                | DELETE /autoTagging/{id}                          |

## Settings: general and UI

| Done | Apps | Screen or action                                                          | Endpoint                                                       |
| ---- | ---- | ------------------------------------------------------------------------- | -------------------------------------------------------------- |
| [x]  | SRP  | General (host, security, proxy, logging, updates, backups): read and save | GET /config/host, PUT /config/host/{id}                        |
| [x]  | SRP  | UI: read and save                                                         | GET /config/ui, PUT /config/ui/{id}                            |
| [x]  | SRP  | Reset API key                                                             | POST /command `ResetApiKey`                                    |
| [x]  | SRP  | UI languages                                                              | GET /localization/language (SR), GET /localization/options (P) |
| [x]  | P    | Development (hidden screen): read and save                                | GET /config/development, PUT /config/development/{id}          |

## System (`/system/*`)

| Done | Apps | Screen or action                                   | Endpoint                                                             |
| ---- | ---- | -------------------------------------------------- | -------------------------------------------------------------------- |
| [x]  | SRP  | Status: health, about                              | GET /health, GET /system/status                                      |
| [x]  | SR   | Status: disk space                                 | GET /diskspace                                                       |
| [x]  | SRP  | Test all from health messages                      | POST /{indexer,downloadclient,...}/testall                           |
| [x]  | SRP  | Tasks: scheduled list, run now, queue              | GET /system/task, GET, POST /command                                 |
| [ ]  | SRP  | Backups: list, download, delete                    | GET /system/backup, DELETE /system/backup/{id}                       |
| [x]  | SRP  | Back up now                                        | POST /command `Backup`                                               |
| [x]  | SRP  | Restore a backup or an uploaded file               | POST /system/backup/restore/{id}, POST /system/backup/restore/upload |
| [x]  | SRP  | Updates: list, install                             | GET /update, POST /command `ApplicationUpdate`                       |
| [x]  | SRP  | Events: list, filter, clear                        | GET /log, POST /command `ClearLog`                                   |
| [x]  | SRP  | Log files: application and updater; view, download | GET /log/file, GET /log/file/update                                  |
| [x]  | SRP  | Delete log files                                   | POST /command `DeleteLogFiles`, `DeleteUpdateLogFiles`               |
