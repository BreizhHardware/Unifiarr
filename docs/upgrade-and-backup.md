# Upgrade and backup

Unifiarr keeps its own settings in `unifiarr.db`, in the data directory. Sonarr, Radarr and Prowlarr remain the source of truth for the libraries.

To back up, stop Unifiarr and copy the whole data directory together with `config.yaml`. The database is upgraded automatically at startup. Once upgraded, an older version of Unifiarr refuses to open it: keep the backup to roll back.
