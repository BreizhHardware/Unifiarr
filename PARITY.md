# Feature parity

Screens and actions of the original interfaces, with the endpoint behind each. Inventoried from the frontends of Sonarr v4.0.20.3014, Radarr v7.1.2.11103 and Prowlarr v3.2.1.5871.

Endpoints are relative to `/api/v3` (Sonarr, Radarr) or `/api/v1` (Prowlarr). Apps: **S** Sonarr, **R** Radarr, **P** Prowlarr.

Tick a line only once it is implemented **and tested**.

## Shell (all screens)

| Done | Apps | Screen or action                                              | Endpoint                                                |
| ---- | ---- | ------------------------------------------------------------- | ------------------------------------------------------- |
| [ ]  | SRP  | Sidebar, header, health and queue badges                      | GET /system/status, GET /health, GET /queue/status (SR) |
| [ ]  | SRP  | Global search box (library titles; indexer names in Prowlarr) | client side                                             |
| [ ]  | SRP  | Restart and shutdown                                          | POST /system/restart, POST /system/shutdown             |
| [ ]  | SRP  | Keyboard shortcuts help, pending changes prompt               | client side                                             |
| [ ]  | SRP  | Saved custom filters: list, add, edit, delete                 | GET, POST /customFilter, PUT, DELETE /customFilter/{id} |
| [ ]  | SRP  | Background commands: list, start, cancel                      | GET, POST /command, DELETE /command/{id}                |
| [ ]  | SRP  | UI translations                                               | GET /localization                                       |
| [ ]  | SRP  | Real-time updates                                             | SignalR /signalr/messages                               |

## Library (`/`)

| Done | Apps | Screen or action                                                                         | Endpoint                                            |
| ---- | ---- | ---------------------------------------------------------------------------------------- | --------------------------------------------------- |
| [x]  | S    | List series                                                                              | GET /series                                         |
| [x]  | R    | List movies                                                                              | GET /movie                                          |
| [ ]  | SR   | Poster, overview and table views; display and column options                             | client side                                         |
| [ ]  | SR   | Sort, filter, jump bar                                                                   | client side                                         |
| [ ]  | S    | Toggle series monitoring                                                                 | PUT /series/{id}                                    |
| [ ]  | R    | Toggle movie monitoring                                                                  | PUT /movie/{id}                                     |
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
| [ ]  | S    | History of series, season, episode; mark as failed                          | GET /history/series, GET /history, POST /history/failed/{id}              |
| [x]  | S    | Edit series, move folder                                                    | PUT /series/{id}, GET /series/{id}/folder                                 |
| [x]  | S    | Delete series                                                               | DELETE /series/{id}                                                       |
| [ ]  | S    | Expand or collapse seasons, episode details modal                           | client side                                                               |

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
| [ ]  | R    | History; mark as failed                                                      | GET /history/movie, POST /history/failed/{id}                       |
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
| [ ]  | R    | List collections; views, sort, filter, options | GET /collection                       |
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
| [ ]  | SR   | History: list, filter, details, mark as failed                           | GET /history, POST /history/failed/{id}                        |
| [ ]  | SR   | Blocklist: list, remove, remove selected                                 | GET /blocklist, DELETE /blocklist/{id}, DELETE /blocklist/bulk |
| [ ]  | SR   | Blocklist: clear                                                         | POST /command `ClearBlocklist`                                 |

## Manual import (modal)

| Done | Apps | Screen or action                                                                               | Endpoint                                  |
| ---- | ---- | ---------------------------------------------------------------------------------------------- | ----------------------------------------- |
| [ ]  | SR   | Choose a folder or download; favourite folders                                                 | GET /filesystem (favourites: client side) |
| [ ]  | SR   | List candidates with rejections                                                                | GET /manualimport                         |
| [ ]  | SR   | Reprocess after editing series/movie, season, episodes, quality, languages, group, type, flags | POST /manualimport                        |
| [ ]  | SR   | Import (move or copy)                                                                          | POST /command `ManualImport`              |
| [ ]  | S    | Scan downloaded episodes                                                                       | POST /command `DownloadedEpisodesScan`    |
| [ ]  | R    | Scan downloaded movies                                                                         | POST /command `DownloadedMoviesScan`      |
| [ ]  | SR   | Parse a release title (test parsing)                                                           | GET /parse                                |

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
| [ ]  | P    | List indexers                                            | GET /indexer                            |
| [ ]  | P    | indexers: available implementations and presets          | GET /indexer/schema                     |
| [ ]  | P    | indexers: add, edit, clone                               | POST /indexer, PUT /indexer/{id}        |
| [ ]  | P    | indexers: delete                                         | DELETE /indexer/{id}                    |
| [ ]  | P    | indexers: test                                           | POST /indexer/test                      |
| [ ]  | P    | indexers: test all                                       | POST /indexer/testall                   |
| [ ]  | P    | indexers: bulk edit and tags                             | PUT /indexer/bulk                       |
| [ ]  | P    | indexers: bulk delete                                    | DELETE /indexer/bulk                    |
| [ ]  | P    | Indexer info: details, categories, capabilities, history | GET /indexer/{id}, GET /history/indexer |
| [ ]  | P    | Indexer status (failures)                                | GET /indexerStatus                      |
| [ ]  | P    | Standard categories                                      | GET /indexer/categories                 |
| [ ]  | P    | Sync indexers to applications                            | POST /command `ApplicationIndexerSync`  |
| [ ]  | P    | Statistics with filters                                  | GET /indexerStats                       |

## Prowlarr search and history (`/search`, `/history`)

| Done | Apps | Screen or action                                   | Endpoint                        |
| ---- | ---- | -------------------------------------------------- | ------------------------------- |
| [ ]  | P    | Manual search by query, indexers, categories, type | GET /search                     |
| [ ]  | P    | Grab one or several releases; download links       | POST /search, POST /search/bulk |
| [ ]  | P    | History: list, filter, details, repeat search      | GET /history                    |
| [ ]  | P    | History: clear                                     | POST /command `ClearHistory`    |

## Settings: media management

| Done | Apps | Screen or action                | Endpoint                                                      |
| ---- | ---- | ------------------------------- | ------------------------------------------------------------- |
| [ ]  | SR   | Media management: read and save | GET /config/mediamanagement, PUT /config/mediamanagement/{id} |
| [ ]  | SR   | Naming: read and save           | GET /config/naming, PUT /config/naming/{id}                   |
| [ ]  | SR   | Naming examples                 | GET /config/naming/examples                                   |
| [x]  | SR   | Root folders: list, add, remove | GET, POST /rootFolder, DELETE /rootFolder/{id}                |

## Settings: profiles and quality

| Done | Apps | Screen or action                                        | Endpoint                                              |
| ---- | ---- | ------------------------------------------------------- | ----------------------------------------------------- |
| [ ]  | SR   | List quality profiles                                   | GET /qualityprofile                                   |
| [ ]  | SR   | quality profiles: available implementations and presets | GET /qualityprofile/schema                            |
| [ ]  | SR   | quality profiles: add, edit, clone                      | POST /qualityprofile, PUT /qualityprofile/{id}        |
| [ ]  | SR   | quality profiles: delete                                | DELETE /qualityprofile/{id}                           |
| [ ]  | SR   | List delay profiles                                     | GET /delayprofile                                     |
| [ ]  | SR   | delay profiles: add, edit, clone                        | POST /delayprofile, PUT /delayprofile/{id}            |
| [ ]  | SR   | delay profiles: delete                                  | DELETE /delayprofile/{id}                             |
| [ ]  | SR   | List release profiles                                   | GET /releaseprofile                                   |
| [ ]  | SR   | release profiles: add, edit, clone                      | POST /releaseprofile, PUT /releaseprofile/{id}        |
| [ ]  | SR   | release profiles: delete                                | DELETE /releaseprofile/{id}                           |
| [ ]  | SR   | Reorder delay profiles                                  | PUT /delayprofile/reorder/{id}                        |
| [ ]  | SR   | Languages                                               | GET /language                                         |
| [ ]  | SR   | Quality definitions: read, save                         | GET /qualitydefinition, PUT /qualitydefinition/update |
| [ ]  | SR   | Reset quality definitions                               | POST /command `ResetQualityDefinitions`               |

## Settings: custom formats

| Done | Apps | Screen or action                                            | Endpoint                                   |
| ---- | ---- | ----------------------------------------------------------- | ------------------------------------------ |
| [ ]  | SR   | List custom formats                                         | GET /customformat                          |
| [ ]  | SR   | custom formats: available implementations and presets       | GET /customformat/schema                   |
| [ ]  | SR   | custom formats: add, edit, clone                            | POST /customformat, PUT /customformat/{id} |
| [ ]  | SR   | custom formats: delete                                      | DELETE /customformat/{id}                  |
| [ ]  | SR   | custom formats: bulk edit and tags                          | PUT /customformat/bulk                     |
| [ ]  | SR   | custom formats: bulk delete                                 | DELETE /customformat/bulk                  |
| [ ]  | SR   | Import and export a custom format as JSON; clone conditions | client side, POST /customformat            |

## Settings: indexers

| Done | Apps | Screen or action                                       | Endpoint                                      |
| ---- | ---- | ------------------------------------------------------ | --------------------------------------------- |
| [ ]  | SR   | List indexers                                          | GET /indexer                                  |
| [ ]  | SR   | indexers: available implementations and presets        | GET /indexer/schema                           |
| [ ]  | SR   | indexers: add, edit, clone                             | POST /indexer, PUT /indexer/{id}              |
| [ ]  | SR   | indexers: delete                                       | DELETE /indexer/{id}                          |
| [ ]  | SR   | indexers: test                                         | POST /indexer/test                            |
| [ ]  | SR   | indexers: test all                                     | POST /indexer/testall                         |
| [ ]  | SR   | indexers: bulk edit and tags                           | PUT /indexer/bulk                             |
| [ ]  | SR   | indexers: bulk delete                                  | DELETE /indexer/bulk                          |
| [ ]  | SR   | Indexer options: read and save                         | GET /config/indexer, PUT /config/indexer/{id} |
| [ ]  | SR   | Indexer flags                                          | GET /indexerFlag                              |
| [ ]  | P    | List indexer proxies                                   | GET /indexerProxy                             |
| [ ]  | P    | indexer proxies: available implementations and presets | GET /indexerProxy/schema                      |
| [ ]  | P    | indexer proxies: add, edit, clone                      | POST /indexerProxy, PUT /indexerProxy/{id}    |
| [ ]  | P    | indexer proxies: delete                                | DELETE /indexerProxy/{id}                     |
| [ ]  | P    | indexer proxies: test                                  | POST /indexerProxy/test                       |
| [ ]  | P    | List sync profiles                                     | GET /appprofile                               |
| [ ]  | P    | sync profiles: available implementations and presets   | GET /appprofile/schema                        |
| [ ]  | P    | sync profiles: add, edit, clone                        | POST /appprofile, PUT /appprofile/{id}        |
| [ ]  | P    | sync profiles: delete                                  | DELETE /appprofile/{id}                       |

## Settings: applications (Prowlarr)

| Done | Apps | Screen or action                                    | Endpoint                                   |
| ---- | ---- | --------------------------------------------------- | ------------------------------------------ |
| [ ]  | P    | List applications                                   | GET /applications                          |
| [ ]  | P    | applications: available implementations and presets | GET /applications/schema                   |
| [ ]  | P    | applications: add, edit, clone                      | POST /applications, PUT /applications/{id} |
| [ ]  | P    | applications: delete                                | DELETE /applications/{id}                  |
| [ ]  | P    | applications: test                                  | POST /applications/test                    |
| [ ]  | P    | applications: test all                              | POST /applications/testall                 |
| [ ]  | P    | applications: bulk edit and tags                    | PUT /applications/bulk                     |
| [ ]  | P    | applications: bulk delete                           | DELETE /applications/bulk                  |

## Settings: download clients

| Done | Apps | Screen or action                                        | Endpoint                                                    |
| ---- | ---- | ------------------------------------------------------- | ----------------------------------------------------------- |
| [ ]  | SRP  | List download clients                                   | GET /downloadclient                                         |
| [ ]  | SRP  | download clients: available implementations and presets | GET /downloadclient/schema                                  |
| [ ]  | SRP  | download clients: add, edit, clone                      | POST /downloadclient, PUT /downloadclient/{id}              |
| [ ]  | SRP  | download clients: delete                                | DELETE /downloadclient/{id}                                 |
| [ ]  | SRP  | download clients: test                                  | POST /downloadclient/test                                   |
| [ ]  | SRP  | download clients: test all                              | POST /downloadclient/testall                                |
| [ ]  | SRP  | download clients: bulk edit and tags                    | PUT /downloadclient/bulk                                    |
| [ ]  | SRP  | download clients: bulk delete                           | DELETE /downloadclient/bulk                                 |
| [ ]  | SR   | Download client options: read and save                  | GET /config/downloadclient, PUT /config/downloadclient/{id} |
| [ ]  | SR   | List remote path mappings                               | GET /remotepathmapping                                      |
| [ ]  | SR   | remote path mappings: add, edit, clone                  | POST /remotepathmapping, PUT /remotepathmapping/{id}        |
| [ ]  | SR   | remote path mappings: delete                            | DELETE /remotepathmapping/{id}                              |

## Settings: import lists

| Done | Apps | Screen or action                                             | Endpoint                                                                                                      |
| ---- | ---- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| [ ]  | SR   | List import lists                                            | GET /importlist                                                                                               |
| [ ]  | SR   | import lists: available implementations and presets          | GET /importlist/schema                                                                                        |
| [ ]  | SR   | import lists: add, edit, clone                               | POST /importlist, PUT /importlist/{id}                                                                        |
| [ ]  | SR   | import lists: delete                                         | DELETE /importlist/{id}                                                                                       |
| [ ]  | SR   | import lists: test                                           | POST /importlist/test                                                                                         |
| [ ]  | SR   | import lists: test all                                       | POST /importlist/testall                                                                                      |
| [ ]  | SR   | import lists: bulk edit and tags                             | PUT /importlist/bulk                                                                                          |
| [ ]  | SR   | import lists: bulk delete                                    | DELETE /importlist/bulk                                                                                       |
| [ ]  | SR   | Import list options: read and save                           | GET /config/importlist, PUT /config/importlist/{id}                                                           |
| [ ]  | S    | Import list exclusions: list, add, edit, delete, bulk delete | GET /importlistexclusion/paged, POST, PUT, DELETE /importlistexclusion/{id}, DELETE /importlistexclusion/bulk |
| [ ]  | R    | Import list exclusions: list, add, edit, delete, bulk delete | GET /exclusions/paged, POST, PUT, DELETE /exclusions/{id}, DELETE /exclusions/bulk                            |

## Settings: connections, metadata, tags

| Done | Apps | Screen or action                                          | Endpoint                                          |
| ---- | ---- | --------------------------------------------------------- | ------------------------------------------------- |
| [ ]  | SRP  | List connections                                          | GET /notification                                 |
| [ ]  | SRP  | connections: available implementations and presets        | GET /notification/schema                          |
| [ ]  | SRP  | connections: add, edit, clone                             | POST /notification, PUT /notification/{id}        |
| [ ]  | SRP  | connections: delete                                       | DELETE /notification/{id}                         |
| [ ]  | SRP  | connections: test                                         | POST /notification/test                           |
| [ ]  | SR   | Metadata consumers: list, edit                            | GET /metadata, PUT /metadata/{id}                 |
| [ ]  | R    | Metadata options (certification country): read and save   | GET /config/metadata, PUT /config/metadata/{id}   |
| [ ]  | SRP  | Tags: list, add, delete, usage details                    | GET, POST /tag, DELETE /tag/{id}, GET /tag/detail |
| [ ]  | SR   | List auto tagging rules                                   | GET /autoTagging                                  |
| [ ]  | SR   | auto tagging rules: available implementations and presets | GET /autoTagging/schema                           |
| [ ]  | SR   | auto tagging rules: add, edit, clone                      | POST /autoTagging, PUT /autoTagging/{id}          |
| [ ]  | SR   | auto tagging rules: delete                                | DELETE /autoTagging/{id}                          |

## Settings: general and UI

| Done | Apps | Screen or action                                                          | Endpoint                                                       |
| ---- | ---- | ------------------------------------------------------------------------- | -------------------------------------------------------------- |
| [ ]  | SRP  | General (host, security, proxy, logging, updates, backups): read and save | GET /config/host, PUT /config/host/{id}                        |
| [ ]  | SRP  | UI: read and save                                                         | GET /config/ui, PUT /config/ui/{id}                            |
| [ ]  | SRP  | Reset API key                                                             | POST /command `ResetApiKey`                                    |
| [ ]  | SRP  | UI languages                                                              | GET /localization/language (SR), GET /localization/options (P) |
| [ ]  | P    | Development (hidden screen): read and save                                | GET /config/development, PUT /config/development/{id}          |

## System (`/system/*`)

| Done | Apps | Screen or action                                   | Endpoint                                                             |
| ---- | ---- | -------------------------------------------------- | -------------------------------------------------------------------- |
| [ ]  | SRP  | Status: health, about                              | GET /health, GET /system/status                                      |
| [ ]  | SR   | Status: disk space                                 | GET /diskspace                                                       |
| [ ]  | SRP  | Test all from health messages                      | POST /{indexer,downloadclient,...}/testall                           |
| [ ]  | SRP  | Tasks: scheduled list, run now, queue              | GET /system/task, GET, POST /command                                 |
| [ ]  | SRP  | Backups: list, download, delete                    | GET /system/backup, DELETE /system/backup/{id}                       |
| [ ]  | SRP  | Back up now                                        | POST /command `Backup`                                               |
| [ ]  | SRP  | Restore a backup or an uploaded file               | POST /system/backup/restore/{id}, POST /system/backup/restore/upload |
| [ ]  | SRP  | Updates: list, install                             | GET /update, POST /command `ApplicationUpdate`                       |
| [ ]  | SRP  | Events: list, filter, clear                        | GET /log, POST /command `ClearLog`                                   |
| [ ]  | SRP  | Log files: application and updater; view, download | GET /log/file, GET /log/file/update                                  |
| [ ]  | SRP  | Delete log files                                   | POST /command `DeleteLogFiles`, `DeleteUpdateLogFiles`               |
