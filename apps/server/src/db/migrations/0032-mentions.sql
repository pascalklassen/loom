-- The Pages the person mentioned in a Session's messages, each of which it may read
-- and change with everything in it. Only the Page that was picked is kept: what is
-- in it is asked anew each time. The row goes with the Session, and with the Page
-- once that is deleted for good.
CREATE TABLE session_mentions (
  session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  PRIMARY KEY (session_id, page_id)
) WITHOUT ROWID;
CREATE INDEX session_mentions_of_page ON session_mentions (page_id);
