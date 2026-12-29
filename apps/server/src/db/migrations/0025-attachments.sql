-- The Attachments Loom keeps: files in `attachments/` of the data folder, each
-- named by its `id`, the SHA-256 of its content in hex (apps/server/src/attachments).
-- A row comes before its file and goes after it, so one without a file is missing.
-- What holds one isn't written down here: it is looked up in the texts themselves
-- before one is removed. A backup names those that are rows in it.
CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  size INTEGER NOT NULL,
  -- When it last came in, or was added once more.
  added_at INTEGER NOT NULL
);
