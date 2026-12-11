-- raises-write-floor
-- Tasks are now Workspaces (docs/decisions/workspaces.md). The rows stay;
-- only the names change, so an older build, which looks for `tasks`, may
-- read this file but no longer write to it.
ALTER TABLE tasks RENAME TO workspaces;
ALTER TABLE sessions RENAME COLUMN task_id TO workspace_id;
