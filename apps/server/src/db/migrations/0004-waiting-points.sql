-- Waiting points (plan step 4.6): where a Session waits for the person. The
-- first answer wins by compare-and-set on `state` ('open' to 'answered'); a
-- withdrawn point ('withdrawn') can no longer be answered. `point` and
-- `answer` are the contract's shapes as JSON.
CREATE TABLE waiting_points (
  session_id TEXT NOT NULL,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  point TEXT NOT NULL,
  state TEXT NOT NULL,
  answer TEXT,
  answered_by TEXT,
  opened_at INTEGER NOT NULL,
  closed_at INTEGER,
  PRIMARY KEY (session_id, id)
) WITHOUT ROWID;
