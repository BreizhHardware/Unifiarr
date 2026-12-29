# Upgrade and backup

Unifiarr keeps in `unifiarr.db`, in the data directory: the accounts, the servers added from the interface **with their API keys, unencrypted**, the custom filters, the cleanup rules, log and kept titles, the Discord webhook (unencrypted), the favourites and the applied TRaSH profiles. Sonarr, Radarr and Prowlarr remain the source of truth for the libraries.

## Backup

Stop Unifiarr, copy the whole data directory together with `config.yaml`, and start it again. Protect the copy: it holds keys.

```bash
docker compose stop unifiarr
```

```bash
docker compose cp unifiarr:/data ./backup
```

```bash
docker compose start unifiarr
```

## Upgrade

Back up, then:

```bash
docker compose pull
```

```bash
docker compose up -d
```

The database is upgraded at startup. Once upgraded, an older version of Unifiarr refuses to open it: restore the backup to roll back.
