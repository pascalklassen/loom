-- A Page's Versions, in the order they were made. The newest is the Page as it
-- is now, so its `content` is null; it is filled in as the next one starts:
-- JSON (`pageContent` in packages/contract/src/page.ts), compressed (raw
-- deflate), its document in `format`. A Version goes on while the same author
-- does (apps/server/src/pages/page-history.ts); `turn` names a Session's turn,
-- or the one thing done that made it, and is null for the person's sittings.
-- `at` is its last change, and `change_id` that change's id, also once the
-- change itself is gone. `reason` is JSON (`versionReason`) or null.
CREATE TABLE page_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  author TEXT NOT NULL,
  author_id TEXT,
  turn TEXT,
  reason TEXT,
  change_id INTEGER NOT NULL,
  format INTEGER,
  content BLOB
);
CREATE INDEX page_versions_of_page ON page_versions (page_id, id);
-- How to read each format of a Page's text (`KeptSchema` in
-- packages/pages/src/schema-kept.ts), as the last build that wrote it knew it.
CREATE TABLE page_formats (
  format INTEGER PRIMARY KEY,
  schema TEXT NOT NULL
);
-- The Pages from before there was a history start it as they are.
INSERT INTO page_versions (page_id, at, author, author_id, change_id)
SELECT page_id, at, author, author_id, id FROM page_changes
WHERE id IN (SELECT max(id) FROM page_changes GROUP BY page_id)
ORDER BY id;
