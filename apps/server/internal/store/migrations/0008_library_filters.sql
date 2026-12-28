-- The filters of the library the user saved, their conditions as JSON.
CREATE TABLE library_filters (
    id         INTEGER PRIMARY KEY,
    label      TEXT NOT NULL,
    conditions TEXT NOT NULL
);
