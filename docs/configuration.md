# Configuration

## Environment variables

| Variable             | Default                         | Description                                                               |
| -------------------- | ------------------------------- | ------------------------------------------------------------------------- |
| `UNIFIARR_ADDR`      | `:8080`                         | Address the server listens on                                             |
| `UNIFIARR_CONFIG`    | `/config/config.yaml`           | Configuration file. Only the default file may be absent                   |
| `UNIFIARR_DATA_DIR`  | `./data` (`/data` in the image) | Directory of the SQLite database                                          |
| `UNIFIARR_LOG_LEVEL` | `info`                          | `debug`, `info`, `warn` or `error`. Logs are JSON lines on standard error |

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
