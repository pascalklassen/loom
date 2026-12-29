-- The open copies of Pages that sent anything (`client` in page_changes): how many
-- of a copy's changes were taken, and the change the last of them made. A change
-- that is sent again, since its answer was lost, is known by its number, also once
-- the single changes are thinned out. A copy that has `ended` sends nothing more:
-- its window is gone, and another copy carries on what it had left. A row is small,
-- and stays as long as its Page, since a device may come back after months.
CREATE TABLE page_copies (
  client TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  taken INTEGER NOT NULL,
  change_id INTEGER,
  ended INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
CREATE INDEX page_copies_of_page ON page_copies (page_id);
