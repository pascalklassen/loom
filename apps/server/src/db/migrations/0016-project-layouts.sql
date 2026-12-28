-- A Project's own code keeps its layout too, as a Workspace's does: one row per
-- Project. named_layouts (0014) is no longer read or written: layouts saved by
-- name are gone, and a migration only adds.
CREATE TABLE project_layouts (
  project_id TEXT PRIMARY KEY,
  layout TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
