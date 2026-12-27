-- What Unifiarr applied from the TRaSH Guides, by trash_id.
CREATE TABLE trash_formats (
    instance    TEXT NOT NULL,
    trash_id    TEXT NOT NULL,
    instance_id INTEGER NOT NULL,
    PRIMARY KEY (instance, trash_id)
);
CREATE TABLE trash_profiles (
    instance    TEXT NOT NULL,
    trash_id    TEXT NOT NULL,
    instance_id INTEGER NOT NULL,
    hash        TEXT NOT NULL,
    options     TEXT NOT NULL,
    PRIMARY KEY (instance, trash_id)
);
-- The state before each application, to restore it.
CREATE TABLE trash_snapshots (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    instance   TEXT NOT NULL,
    profile    TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    data       TEXT NOT NULL
);
