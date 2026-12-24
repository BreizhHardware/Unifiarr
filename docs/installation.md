# Installation

No release exists yet. Once one does, images will be published to `ghcr.io/breizhhardware/unifiarr` for `linux/amd64` and `linux/arm64`, and `docker-compose.yml` at the root of the repository will run it:

Copy `config.example.yaml` to `config.yaml`, declare your [instances](/configuration), put the API keys in `.env`, then:

```bash
docker compose up -d
```

The server listens on port 8080. See the repository README to verify the image signature.

## Development builds

Every change merged into `develop` publishes `ghcr.io/breizhhardware/unifiarr:develop`. These builds are not releases: they are neither signed nor attested, and can break at any time.
