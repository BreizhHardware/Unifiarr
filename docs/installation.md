# Installation

Images are published to `ghcr.io/breizhhardware/unifiarr` for `linux/amd64` and `linux/arm64`. You need Docker with Compose, and the API key of each application (**Settings → General** in Sonarr, Radarr and Prowlarr).

::: info
Until the first release, only the [development builds](#development-builds) exist: use the `develop` tag instead of `latest`.
:::

## With Docker Compose

Put the three files below in one directory.

`docker-compose.yml`:

```yaml
services:
  unifiarr:
    image: ghcr.io/breizhhardware/unifiarr:latest
    restart: unless-stopped
    ports:
      - '8080:8080'
    env_file: .env
    volumes:
      - ./config.yaml:/config/config.yaml:ro
      - data:/data
    read_only: true
    cap_drop: [ALL]
    security_opt: ['no-new-privileges:true']

volumes:
  data:
```

`config.yaml`, with the addresses as the container sees them:

```yaml
instances:
  - id: sonarr
    name: Sonarr
    type: sonarr
    url: http://sonarr:8989
    apiKeyEnv: SONARR_API_KEY
  - id: radarr
    name: Radarr
    type: radarr
    url: http://radarr:7878
    apiKeyEnv: RADARR_API_KEY
```

`.env`, readable by you only:

```bash
SONARR_API_KEY=
RADARR_API_KEY=
```

Start it:

```bash
docker compose up -d
```

`config.yaml` is optional: without servers in it, delete its volume line and add them from the interface.

## First start

1. Read the setup code in the logs:

```bash
docker compose logs unifiarr
```

2. Open `http://<your host>:8080` and create the account with that code.
3. On an installation without any server, an assistant helps to connect them. They are also under **Settings → Servers**.

Serve Unifiarr over HTTPS if it is reachable from outside your network, see [behind a reverse proxy](configuration.md#behind-a-reverse-proxy).

## Verifying the image

Releases are signed and attested, see [the README](https://github.com/BreizhHardware/Unifiarr#verifying-images).

## Development builds

Every change merged into `develop` publishes `ghcr.io/breizhhardware/unifiarr:develop`. These builds are not releases: they are neither signed nor attested, and can break at any time.
