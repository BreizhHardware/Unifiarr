# Settings and System

![The servers](/screenshots/servers.png)

Both areas work one instance at a time: pick the instance, then the screen. Options
that differ between applications are never merged, and each application only shows
what it has. What Unifiarr saves is what the application keeps: its own checks
refuse invalid values, and their messages are shown.

## Settings

| Screen                                                                          | Applications                                   |
| ------------------------------------------------------------------------------- | ---------------------------------------------- |
| Indexers, download clients, import lists, connections, metadata, tags           | Sonarr, Radarr, and Prowlarr where it has them |
| Root folders, media management, naming with examples, options                   | Sonarr, Radarr                                 |
| Quality profiles and definitions, custom formats                                | Sonarr, Radarr                                 |
| Delay and release profiles, auto tagging, remote path mappings, list exclusions | Sonarr, Radarr                                 |
| Indexer proxies, applications, sync profiles                                    | Prowlarr                                       |
| General, interface                                                              | All                                            |

Quality sizes are edited per definition, except in Sonarr v5, which keeps them in
each quality profile.

Custom formats are exported and imported as JSON.

### Indexers and Prowlarr

Manage indexers in Prowlarr. In Sonarr and Radarr, the ones Prowlarr synced are
marked: Prowlarr may overwrite what you change there.

### Secrets

API keys and passwords of the applications never reach the browser. A field
showing `********` keeps its stored value unless you replace it.

**Reset API key** creates a new key in the application. Unifiarr loses access to
that instance until you put the new key in its
[configuration](../configuration.md) and restart it.

## System

Status with health warnings and disks, tasks, command queue, backups, updates,
events and log files. A warning about indexers or download clients offers to test
them all again.

Backups can be made, restored and deleted, but not downloaded through Unifiarr:
they hold the API key and passwords of the application. Download them from the
application itself.
