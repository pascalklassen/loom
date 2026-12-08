-- Devices (plan step 6.2, docs/decisions/loopback-security.md): each browser
-- that signed in. Only the SHA-256 hash of its token is kept. A revoked or
-- expired Device is deleted, so its cookie stops working.
CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  signed_in_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  last_seen_from TEXT
);
