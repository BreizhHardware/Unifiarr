-- Every deletion of the cleanup, kept even when it failed.
CREATE TABLE cleanup_log (
    id       INTEGER PRIMARY KEY,
    at       TEXT NOT NULL,
    instance TEXT NOT NULL,
    title    TEXT NOT NULL,
    season   INTEGER,
    size     INTEGER NOT NULL,
    watched  INTEGER NOT NULL,
    since    TEXT NOT NULL,
    outcome  TEXT NOT NULL
);
