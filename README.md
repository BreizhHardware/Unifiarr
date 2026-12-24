# Unifiarr

One self-hosted web interface for your Sonarr, Radarr and Prowlarr instances, in the style of Sonarr v5. The three applications stay the engine and the source of truth.

## Project status

Early development (phase 0, foundations). **Not usable yet.**

| Phase | Content                                              | Status      |
| ----- | ---------------------------------------------------- | ----------- |
| 0     | Inventory and foundations                            | In progress |
| 1–6   | Core, library, actions, activity, indexers, settings | Planned     |
| 7–8   | TRaSH Guides profiles, media cleanup                 | Planned     |
| 9     | 1.0                                                  | Planned     |

Screenshots will come with the first screens.

See the [supported versions](docs/compatibility.md) of Sonarr, Radarr and Prowlarr.

## Quick start (development)

Requires Go 1.27, Node 24 and pnpm.

```bash
pnpm install
```

```bash
pnpm exec nx run server:build
```

```bash
./apps/server/dist/unifiarr
```

Then open <http://localhost:8080>.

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
