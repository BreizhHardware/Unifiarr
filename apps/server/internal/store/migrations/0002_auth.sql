CREATE TABLE users (
    username      TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL
);

-- token_hash is the SHA-256 of the cookie: a copy of the database opens no session.
CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    username   TEXT NOT NULL,
    method     TEXT NOT NULL,
    expires_at INTEGER NOT NULL
);
