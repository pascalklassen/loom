-- Tasks (plan step 5.3, docs/decisions/tasks.md): one change in one Project,
-- made in its own Worktree by one Session. `prompt` is the first message,
-- held until setup is done. `state` is one of the contract's task states.
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  permission_mode TEXT NOT NULL,
  model TEXT,
  state TEXT NOT NULL,
  worktree_id TEXT,
  session_id TEXT,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- A task's Session works in the task's Worktree: `cwd` is that folder, null
-- for a Project's own Chats, which work in the Project's folder.
ALTER TABLE sessions ADD COLUMN task_id TEXT;
ALTER TABLE sessions ADD COLUMN cwd TEXT;
