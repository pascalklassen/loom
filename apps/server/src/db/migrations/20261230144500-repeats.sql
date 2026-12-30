-- raises-write-floor
-- A Template can make rows by itself (docs/adr/0011). When it does is in `databases.setup`,
-- with the Database's other settings, and an older build doesn't know a change to it, so it
-- may no longer write to this file.

-- When each Template that repeats was looked at last: what was planned since then was missed.
CREATE TABLE repeats (
  template_id TEXT PRIMARY KEY,
  looked_on TEXT NOT NULL
);
-- The row that stands for a day of a Template's. It outlives its Page, or one that somebody
-- deleted for good would be made again.
CREATE TABLE repeated_rows (
  template_id TEXT NOT NULL,
  day TEXT NOT NULL,
  page_id TEXT NOT NULL,
  -- 'made' by Loom; 'away', in the Trash by Loom, as its day isn't planned any more; or
  -- 'theirs', which Loom leaves alone.
  state TEXT NOT NULL,
  -- What the row held as it was made and what its Template gave then, as JSON.
  made_with TEXT,
  PRIMARY KEY (template_id, day)
);
CREATE INDEX repeated_rows_page ON repeated_rows (page_id);
