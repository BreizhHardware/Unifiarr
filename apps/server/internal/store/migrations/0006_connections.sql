-- Servers added from the interface, beside those of the configuration file.
CREATE TABLE connections (
    id      TEXT PRIMARY KEY,
    kind    TEXT NOT NULL,
    name    TEXT NOT NULL,
    url     TEXT NOT NULL,
    api_key TEXT NOT NULL,
    sonarr  TEXT NOT NULL,
    radarr  TEXT NOT NULL
);
