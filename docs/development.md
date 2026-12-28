# Development

## Devcontainer

Open the repository in a devcontainer. It provides Go, Node, pnpm and the git hooks, and starts disposable Sonarr v4 and v5, two Radarr and Prowlarr instances, seeded automatically with a random API key stored in `.devcontainer/.env` (ignored by git).

| Instance  | Address inside the devcontainer |
| --------- | ------------------------------- |
| Sonarr    | `http://sonarr:8989`            |
| Sonarr v5 | `http://sonarr-v5:8989`         |
| Radarr    | `http://radarr:7878`            |
| Radarr 4K | `http://radarr-4k:7878`         |
| Prowlarr  | `http://prowlarr:9696`          |

## Without instances

Start the server in [demonstration mode](/configuration#demonstration-mode) with `UNIFIARR_DEMO=true`.

## Tests against the instances

CI runs the integration tests (real-time client, proxy, single sign-on with a disposable Dex provider) and the end-to-end journey against these instances. To do the same locally, with Docker running:

```bash
.devcontainer/test-instances.sh
```

Pass `stable` or `nightly` to test the newest releases, and set `KEEP=1` to leave the containers up. The tests write to the instances: never point them at real ones.

## Commands

Every task is an Nx target.

| Command                                                               | Purpose                          |
| --------------------------------------------------------------------- | -------------------------------- |
| `pnpm exec nx run server:serve`                                       | Run the server                   |
| `pnpm exec nx run web:serve`                                          | Run the frontend with hot reload |
| `pnpm exec nx run-many -t format-check lint typecheck test build e2e` | Run every check                  |
| `pnpm exec nx run coverage:gate`                                      | Run tests and coverage gates     |
| `pnpm exec nx run docs:serve`                                         | Preview this site                |

## Coverage

Unit and integration tests, and end-to-end tests alone, must each cover at least 80 % of the backend and of the frontend, and must not drop below `coverage-baseline.json`. The only exclusions are test files (and generated code, none yet).

## Translations

Edit English sources only (`apps/web/src/i18n/en.json`). Translations come from Crowdin, which opens pull requests against `develop`. GitHub does not start CI on those automatically: close and reopen the pull request.
