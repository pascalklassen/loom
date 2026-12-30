-- raises-write-floor
-- What was picked for a CSV file, by the names of its columns, kept with the Database it
-- went into. The Trash may hold many rows as one entry from here on, which an older Loom
-- can't read.
CREATE TABLE import_picks (
  database_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  -- `csvHeaderKey` of the names.
  header TEXT NOT NULL,
  -- `csvPicks`, as JSON.
  picks TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (database_id, header)
);

-- 1 when the turn made rows of a file in this Database: the chat names it alone, so they are
-- undone with it.
ALTER TABLE turn_undos ADD COLUMN imported INTEGER NOT NULL DEFAULT 0;
