-- Worktrees (plan step 5.2, docs/decisions/worktrees.md).
--
-- A Project's setup and check commands, as the person typed them; null is none.
ALTER TABLE projects ADD COLUMN setup_command TEXT;
ALTER TABLE projects ADD COLUMN check_command TEXT;

-- Every Worktree Loom has made. A row is never deleted: removal marks it
-- 'removed', so its path (`path_key`, lower case on Windows) is never handed
-- out again. `state` is 'creating', 'ready', 'removing' or 'removed'.
-- `branch_kept` is set by removal: 1 when the branch held unmerged work.
-- `notes` is a JSON array of lines about the create, such as files copied.
CREATE TABLE worktrees (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  path TEXT NOT NULL,
  path_key TEXT NOT NULL UNIQUE,
  branch TEXT NOT NULL,
  base_branch TEXT NOT NULL,
  base_commit TEXT NOT NULL,
  state TEXT NOT NULL,
  branch_kept INTEGER,
  notes TEXT NOT NULL,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  removed_at INTEGER
);
CREATE INDEX worktrees_by_project ON worktrees (project_id, created_at);

-- Setup and check commands run in a Worktree. `state` is 'running', 'passed',
-- 'failed' or 'stopped'. `output` is the trimmed tail of what it printed.
CREATE TABLE command_runs (
  id TEXT PRIMARY KEY,
  worktree_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  command TEXT NOT NULL,
  state TEXT NOT NULL,
  exit_code INTEGER,
  output TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER
);
CREATE INDEX command_runs_by_worktree ON command_runs (worktree_id, kind, started_at);
