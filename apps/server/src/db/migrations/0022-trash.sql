-- raises-write-floor
-- The Trash: a row for each thing that was deleted, by its own id: when, and
-- who deleted it, as in page_changes. What is in it keeps its own rows. A 'page'
-- takes everything inside it along: `trashed_with` names the entry a Page went
-- with, null for one that wasn't deleted itself. A 'project' takes all of its
-- own along without a mark on any of it: whoever asks looks at both
-- (src/trash/trash-table.ts). An older build knows nothing of this and would
-- delete a Project's row, so it may no longer write to this file.
CREATE TABLE trash (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL,
  author TEXT NOT NULL,
  author_id TEXT
);
ALTER TABLE pages ADD COLUMN trashed_with TEXT REFERENCES trash (id);
CREATE INDEX pages_in_trash ON pages (trashed_with) WHERE trashed_with IS NOT NULL;
-- Until now removing a Project deleted its row and left its Pages out of reach.
-- Those Projects are in the Trash now, by the one name that is left of them.
INSERT INTO trash (id, kind, at, author)
  SELECT project_id, 'project', max(updated_at), 'person' FROM pages
  WHERE project_id NOT IN (SELECT id FROM projects) GROUP BY project_id;
INSERT INTO projects (id, name, added_at) SELECT id, id, at FROM trash;
