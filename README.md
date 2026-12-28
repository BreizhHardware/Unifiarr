# Unifiarr

One self-hosted web interface for your Sonarr, Radarr and Prowlarr instances, in the style of Sonarr v5. The three applications stay the engine and the source of truth.

![The library, with movies and series of several instances](docs/public/screenshots/library.png)

## What it does

- **One library** for every Sonarr and Radarr instance, with custom filters, and one calendar, search and queue.
- **Manage** titles, files, downloads, settings and system pages, and Prowlarr indexers.
- **TRaSH Guides** quality profiles, applied from the interface.
- **Subtitles** through Bazarr, and a **media cleanup** based on what Jellyfin saw played. Off by default.
- An optional **MCP server** for AI assistants, off and read only by default.
- Local accounts and OpenID Connect. API keys stay on the server.

| Series                                                                        | Calendar                                              |
| ----------------------------------------------------------------------------- | ----------------------------------------------------- |
| ![A series with its seasons and episodes](docs/public/screenshots/series.png) | ![The calendar](docs/public/screenshots/calendar.png) |

| Custom filters                                                   | Media cleanup                                             |
| ---------------------------------------------------------------- | --------------------------------------------------------- |
| ![Building a custom filter](docs/public/screenshots/filters.png) | ![The media cleanup](docs/public/screenshots/cleanup.png) |

The screenshots show the built-in demonstration, with fictional titles.

## Try it

No instance needed: the demonstration serves fictional data.

```bash
docker run --rm -p 8080:8080 -e UNIFIARR_DEMO=true ghcr.io/breizhhardware/unifiarr:develop
```

Open <http://localhost:8080> and sign in as `demo` with the password `demo-password`.

## Install

See the [installation guide](docs/installation.md), the [configuration](docs/configuration.md), the [user guide](docs/guide/index.md) and the [supported versions](docs/compatibility.md).

## Development

Requires Go 1.27, Node 24 and pnpm. See [development](docs/development.md).

```bash
pnpm install
```

```bash
pnpm exec nx run server:build
```

```bash
./apps/server/dist/unifiarr
```

## Verifying images

Release images are signed with cosign (keyless) and carry provenance and an SBOM.

```bash
gh attestation verify oci://ghcr.io/breizhhardware/unifiarr:latest --repo BreizhHardware/Unifiarr
```

```bash
cosign verify ghcr.io/breizhhardware/unifiarr:latest --certificate-oidc-issuer https://token.actions.githubusercontent.com --certificate-identity https://github.com/BreizhHardware/Unifiarr/.github/workflows/release.yml@refs/heads/main
```

Then pin the image by digest (`image: ghcr.io/breizhhardware/unifiarr@sha256:…`).

## AI usage notice

Unifiarr is developed with AI assistance, notably Claude Code. AI-assisted contributions are welcome when disclosed and reviewed by their human author, see [CONTRIBUTING.md](CONTRIBUTING.md#ai-policy).

## License

[GPL-3.0](LICENSE). Sonarr, Radarr and Prowlarr are separate projects; Unifiarr is not affiliated with them.

The interface reuses colors and dimensions of [Sonarr](https://github.com/Sonarr/Sonarr), Copyright (C) Sonarr contributors, GPL-3.0.
