-- raises-write-floor
-- Claude can fill in a Property for each row (docs/adr/0024). That it does is in
-- `properties.setup`, and an older build doesn't know a change to it, so it may no longer
-- write to this file.

-- What Claude put into a row, and from what. While the row still holds that, it is Claude's
-- to change; anything else is somebody's own.
CREATE TABLE filled_values (
  page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  property_id TEXT NOT NULL,
  -- As JSON; 'null' where it found nothing.
  value TEXT NOT NULL,
  -- A digest of what the row said, and of what was asked for.
  made_from TEXT NOT NULL,
  PRIMARY KEY (page_id, property_id)
);
-- The rows Claude has yet to look at.
CREATE TABLE rows_to_fill (
  page_id TEXT PRIMARY KEY REFERENCES pages (id) ON DELETE CASCADE,
  -- Not before this moment: a row that is typed on isn't finished.
  due_at INTEGER NOT NULL,
  -- Why it couldn't, and waits until someone asks again; null for one that is still to come.
  trouble TEXT
);
