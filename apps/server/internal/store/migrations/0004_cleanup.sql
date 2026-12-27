-- Titles someone hearted, by the identifier instances share: TMDB for movies,
-- TVDB for series.
CREATE TABLE favourites (
    kind        TEXT NOT NULL CHECK (kind IN ('movie', 'series')),
    external_id INTEGER NOT NULL,
    PRIMARY KEY (kind, external_id)
);
-- The rules of the cleanup, one row.
CREATE TABLE cleanup_rules (
    id    INTEGER PRIMARY KEY CHECK (id = 1),
    rules TEXT NOT NULL
);
