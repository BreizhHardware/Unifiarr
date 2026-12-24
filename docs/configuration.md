# Configuration

## Environment variables

| Variable                   | Default                         | Description                                                                                        |
| -------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------- |
| `UNIFIARR_ADDR`            | `:8080`                         | Address the server listens on                                                                      |
| `UNIFIARR_CONFIG`          | `/config/config.yaml`           | Configuration file. Only the default file may be absent                                            |
| `UNIFIARR_DATA_DIR`        | `./data` (`/data` in the image) | Directory of the SQLite database                                                                   |
| `UNIFIARR_SETUP_CODE`      | random, logged                  | Protects the creation of the first account. At least 16 characters                                 |
| `UNIFIARR_TRUSTED_PROXIES` | none                            | Addresses or networks of your reverse proxies, comma separated, whose `X-Forwarded-For` is trusted |
| `UNIFIARR_LOG_LEVEL`       | `info`                          | `debug`, `info`, `warn` or `error`. Logs are JSON lines on standard error                          |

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
| `type`       | `sonarr`, `radarr` or `prowlarr`                                                                                  |
| `url`        | `http` or `https` address, with the URL base if the application has one                                           |
| `apiKeyEnv`  | Environment variable holding the API key                                                                          |
| `apiKeyFile` | File holding the API key, such as a Docker secret                                                                 |

Set exactly one of `apiKeyEnv` and `apiKeyFile`. The server refuses to start on an unknown field or an invalid instance, and lists every problem.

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
