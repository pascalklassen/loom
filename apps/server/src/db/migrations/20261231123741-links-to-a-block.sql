-- raises-write-floor
-- A link in a Page's text can lead to one block of another. An older build doesn't know that
-- and would write the link without it, so it may no longer write to this file.
--
-- Where that block is, beside the text that has it: `at` in its document, null once it is gone,
-- and what it says or said last.
CREATE TABLE page_parts (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  at INTEGER,
  words TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX page_parts_of ON page_parts (page_id);
