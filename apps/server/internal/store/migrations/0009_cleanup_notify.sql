-- Where upcoming deletions are announced, and what has already been.
CREATE TABLE cleanup_webhook (
    id  INTEGER PRIMARY KEY CHECK (id = 1),
    url TEXT NOT NULL
);
ALTER TABLE cleanup_pending ADD COLUMN notified INTEGER NOT NULL DEFAULT 0;
