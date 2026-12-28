-- Pages. Each is one whole document in the editor's JSON (`doc`), with the
-- version of its format (packages/pages/src/format.ts) and how many steps it
-- has taken (`version`). workspace_id is null for one directly in its Project.
CREATE TABLE pages (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  workspace_id TEXT,
  title TEXT NOT NULL,
  doc TEXT NOT NULL,
  format INTEGER NOT NULL,
  version INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
-- Every single change to a Page, in the order the server put them: when, and
-- who made it: a 'person' (author_id is their Device, null in the desktop
-- window), a 'session' (its id) or 'loom'. `client` is the open copy it was
-- made in. `edit` is JSON (`pageEdit` in packages/contract/src/page.ts), its
-- steps in `format`; `version` is the one they were made on, null for a change
-- that isn't to the text. An id is never used again.
CREATE TABLE page_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  author TEXT NOT NULL,
  author_id TEXT,
  client TEXT,
  edit TEXT NOT NULL,
  format INTEGER NOT NULL,
  version INTEGER
);
CREATE INDEX page_changes_of_page ON page_changes (page_id, id);
