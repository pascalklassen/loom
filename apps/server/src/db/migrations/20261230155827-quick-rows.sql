-- raises-write-floor
-- A quick note can become a row of any Database: `as_row` tells one from a Task, as each
-- of them offers the Database that got its last one. Which Properties Quick note asks for
-- is kept in `databases.setup` and needs no column; but an older build doesn't know that
-- change in a Page's history and fails on it, so it may no longer write to this file.
ALTER TABLE quick_notes ADD COLUMN as_row INTEGER NOT NULL DEFAULT 0;
