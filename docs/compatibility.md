# Supported versions

Every change is tested against disposable instances of these versions, pinned in `.devcontainer/compose.yml`.

| Application | Tested version | API used        |
| ----------- | -------------- | --------------- |
| Sonarr v4   | 4.0.20.3014    | `/api/v3`       |
| Sonarr v5   | 5.0.0.3190     | `/api/v5`, `v3` |
| Radarr      | 7.1.2.11103    | `/api/v3`       |
| Prowlarr    | 3.2.1.5871     | `/api/v1`       |

Bazarr, Jellyfin and Seerr are optional. Seerr is supported from its API description, and was not tried against a running server. Their versions below were tried by hand, and are not part of the automatic tests.

| Application | Tried version | Used for                       |
| ----------- | ------------- | ------------------------------ |
| Bazarr      | 1.6.3         | Subtitles                      |
| Jellyfin    | 12.4.0        | Watch history, for the cleanup |

Sonarr v5 is still a prerelease: its `/api/v5` does not offer every route yet, so some still go through `/api/v3`.

A weekly workflow runs the same tests against the latest stable and nightly releases, and opens an issue when they fail.
