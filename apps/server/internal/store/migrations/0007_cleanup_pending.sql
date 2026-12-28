-- What the automatic cleanup is about to delete, and what the user told it to
-- keep. A whole title has season -1.
CREATE TABLE cleanup_pending (
    instance TEXT NOT NULL,
    media    INTEGER NOT NULL,
    season   INTEGER NOT NULL,
    title    TEXT NOT NULL,
    size     INTEGER NOT NULL,
    listed   TEXT NOT NULL,
    kept     INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (instance, media, season)
);
