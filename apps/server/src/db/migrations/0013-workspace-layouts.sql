-- Workbench layouts (plan step 8.3, docs/decisions/frontend-state.md): one row
-- per Workspace, its dockview JSON with Loom's panel params. A build reads a
-- layout it can't parse as none, so the workbench falls back to its default.
CREATE TABLE workspace_layouts (
  workspace_id TEXT PRIMARY KEY,
  layout TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
