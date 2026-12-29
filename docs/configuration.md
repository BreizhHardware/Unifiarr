# Configuration

## Environment variables

| Variable                   | Default                         | Description                                                                                        |
| -------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------- |
| `UNIFIARR_ADDR`            | `:8080`                         | Address the server listens on                                                                      |
| `UNIFIARR_CONFIG`          | `/config/config.yaml`           | Configuration file. Only the default file may be absent                                            |
| `UNIFIARR_DATA_DIR`        | `./data` (`/data` in the image) | Directory of the SQLite database                                                                   |
| `UNIFIARR_SETUP_CODE`      | random, logged                  | Protects the creation of the first account. At least 16 characters                                 |
| `UNIFIARR_TRUSTED_PROXIES` | none                            | Addresses or networks of your reverse proxies, comma separated, whose `X-Forwarded-For` is trusted |
| `UNIFIARR_DEMO`            | off                             | `true` starts the [demonstration mode](#demonstration-mode)                                        |
| `UNIFIARR_LOG_LEVEL`       | `info`                          | `debug`, `info`, `warn` or `error`. Logs are JSON lines on standard error                          |

## Servers from the interface

**Settings → Servers** adds, tries, changes and removes Sonarr, Radarr, Prowlarr, Bazarr, Jellyfin and Seerr servers, without a restart.

- Their API keys are stored in the database of the data directory, unencrypted, as Sonarr and Radarr store theirs: protect that directory and its backups. Keys are never sent back to the browser, and must be entered again when an address changes.
- Servers declared in the configuration file are listed but only change there. They win over a server of the same identifier.

**Settings → Subtitles** changes the languages, language profiles and providers of a Bazarr. Provider passwords and tokens are never sent to the browser. Grouped profiles, and every other setting, stay in Bazarr.

## MCP server

Off by default. **Settings → MCP server** turns it on and shows a token once; point an MCP client at `<your address>/mcp` (Streamable HTTP) with the header `Authorization: Bearer <token>`.

It only reads until you choose otherwise under **What it may do**:

| Level                   | Tools                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Read only (default)     | `list_instances`, `search_library`, `calendar`, `queue`, `cleanup_preview`, `cleanup_log`, `instance_options`, `lookup`, `find_releases`, `list_files` |
| Read and change         | adds `add_title`, `update_title`, `monitor_season`, `search_downloads`, `grab_release`                                                                 |
| Read, change and delete | adds `delete_title`, `delete_file`, `remove_from_queue`, `cleanup_delete`                                                                              |

Each deletion also needs `confirm: true`, and files are only deleted when asked. An assistant can be wrong, or misled by a release name: deleted files do not come back without a recycle bin. Every change is written to the server log. Turning the server off brings it back to read only.

No API key is ever in an answer. Whoever holds the token can do all that is allowed: use HTTPS outside your own network, and what an assistant reads goes to its model provider.

## Instances

Declare any number of instances per application in the configuration file:

```yaml
instances:
  - id: sonarr
    name: Sonarr
    type: sonarr
    url: http://sonarr:8989
    apiKeyEnv: SONARR_API_KEY
  - id: radarr-4k
    name: Radarr 4K
    type: radarr
    url: http://radarr-4k:7878
    apiKeyFile: /run/secrets/radarr_4k_api_key
```

| Field        | Description                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `id`         | 1 to 40 lowercase letters, digits or dashes, unique. It identifies the instance in the database: do not change it |
| `name`       | Name shown in the interface                                                                                       |
| `type`       | `sonarr`, `radarr`, `prowlarr` or `bazarr`                                                                        |
| `url`        | `http` or `https` address, with the URL base if the application has one                                           |
| `apiKeyEnv`  | Environment variable holding the API key                                                                          |
| `apiKeyFile` | File holding the API key, such as a Docker secret                                                                 |

| `sonarr` | Bazarr only: the `id` of the Sonarr instance it handles |
| `radarr` | Bazarr only: the `id` of the Radarr instance it handles |

A Bazarr entry needs `sonarr`, `radarr` or both:

```yaml
- id: bazarr
  name: Bazarr
  type: bazarr
  url: http://bazarr:6767
  apiKeyEnv: BAZARR_API_KEY
  sonarr: sonarr
  radarr: radarr
```

Set exactly one of `apiKeyEnv` and `apiKeyFile`. The server refuses to start on an unknown field or an invalid instance, and lists every problem.

## Media servers

The [cleanup](guide/cleanup.md) reads the watch history of Jellyfin:

```yaml
mediaServers:
  - id: jellyfin
    type: jellyfin
    url: http://jellyfin:8096
    apiKeyEnv: JELLYFIN_API_KEY
```

`id`, `url`, `apiKeyEnv` and `apiKeyFile` work as for instances. `type` is `jellyfin`. The key is one created in the Jellyfin dashboard, under API keys.

The same list takes a Seerr, with `type: seerr` and the API key of its general settings. The cleanup then removes the requests of what it deletes: a request goes once no instance holds a file of the title, or of the seasons it asked for. Pending requests are left alone.

## Signing in

Unifiarr always requires an account. At the first start, the logs show a setup code:

```bash
docker compose logs unifiarr
```

Open Unifiarr and create the account with that code. The password needs at least 12 characters.

- Sessions last 30 days, in an `HttpOnly`, `SameSite=Lax` cookie.
- After 5 failed attempts for one account, or 20 from one address, sign-in is refused for 15 minutes.
- To reset a forgotten password, remove the accounts and create a new one with a new setup code:

```bash
docker compose run --rm unifiarr reset-users
```

```bash
docker compose restart unifiarr
```

### Behind a reverse proxy

Serve Unifiarr over HTTPS and have the proxy send `X-Forwarded-Proto`, so that the session cookie is marked `Secure`. Keep the original `Host` header. Set `UNIFIARR_TRUSTED_PROXIES` to the proxy address: otherwise every visitor seems to come from it, and shares its attempt limit.

## Single sign-on (OIDC)

Unifiarr can also sign users in with an OpenID Connect provider such as Authentik, Authelia or Keycloak, using the authorization code flow with PKCE. Create a confidential client at the provider with the redirect URI `https://<your Unifiarr>/api/auth/oidc/callback`, then add to the configuration file:

```yaml
oidc:
  issuer: https://auth.example.com/application/o/unifiarr/
  clientId: unifiarr
  clientSecretEnv: OIDC_CLIENT_SECRET # or clientSecretFile
  redirectUrl: https://unifiarr.example.com/api/auth/oidc/callback
  allowedUsers: [alice@example.com]
  allowedGroups: [media]
```

| Field           | Description                                                      |
| --------------- | ---------------------------------------------------------------- |
| `issuer`        | Exactly as the provider announces it, trailing slash included    |
| `redirectUrl`   | Public address of Unifiarr followed by `/api/auth/oidc/callback` |
| `allowedUsers`  | Subjects, user names or **verified** email addresses             |
| `allowedGroups` | Groups allowed to sign in                                        |
| `groupsClaim`   | Claim listing the groups, `groups` by default                    |

At least one of `allowedUsers` and `allowedGroups` is required. Do not list user names if your provider lets users choose theirs: use the subject or the email.

- The local account stays available, and must still be created.
- A restart closes single sign-on sessions, so that a changed allow-list applies.
- Signing out of Unifiarr does not sign you out of the provider.

## Demonstration mode

With `UNIFIARR_DEMO=true`, Unifiarr serves fictional Sonarr, Radarr and Prowlarr instances built into the program:

```bash
docker run --rm -p 8080:8080 -e UNIFIARR_DEMO=true ghcr.io/breizhhardware/unifiarr:latest
```

Sign in as `demo` with the password `demo-password`. No instance is contacted, nothing leaves the server, and changes are kept in memory until it stops. It cannot be combined with `UNIFIARR_CONFIG`, and no database is read or written.

Anyone who reaches a demonstration can sign in: expose it only on purpose.
