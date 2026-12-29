-- What a landed Workspace changed, in words: Claude's, or the person's own. NULL when
-- there are none, also while Claude still writes them, so that a stop in between leaves
-- nothing unfinished behind.
ALTER TABLE workspaces ADD COLUMN result TEXT;

-- Whether the person wrote it: then nothing Claude writes takes its place, also when the
-- Workspace lands again.
ALTER TABLE workspaces ADD COLUMN result_by_person INTEGER NOT NULL DEFAULT 0;

-- What a Session's agent knows of its Workspace's Source: the Page as it read it last, or
-- was told of it since, with the Session's own changes. The content is kept itself, as a
-- Version's is, since Versions and single changes are thinned out with time. Its format is
-- the document's. The row goes with the Session, and with the Page once that is deleted
-- for good.
CREATE TABLE sources_read (
  session_id TEXT PRIMARY KEY REFERENCES sessions (id) ON DELETE CASCADE,
  page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  format INTEGER NOT NULL,
  content BLOB NOT NULL
) WITHOUT ROWID;
CREATE INDEX sources_read_of_page ON sources_read (page_id);
