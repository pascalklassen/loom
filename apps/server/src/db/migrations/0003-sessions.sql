-- Sessions and their Transcripts (plan step 4.4,
-- docs/decisions/sessions-and-transcripts.md). A Chat is a Session of kind
-- 'chat'. `handle` is the agent's provider handle as JSON, null until the
-- agent first starts. A Session outlives its Project's removal; clients hide
-- the ones whose Project is gone.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  agent TEXT NOT NULL,
  handle TEXT,
  state TEXT NOT NULL,
  permission_mode TEXT NOT NULL,
  model TEXT,
  last_verdict TEXT,
  last_error TEXT,
  last_turn_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- One row per Transcript event, as JSON. `type` and `block_id` repeat fields
-- of the event, so a block's deltas can be deleted once its final text is in.
CREATE TABLE transcript_entries (
  session_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  at INTEGER NOT NULL,
  type TEXT NOT NULL,
  block_id TEXT,
  event TEXT NOT NULL,
  PRIMARY KEY (session_id, seq)
) WITHOUT ROWID;
