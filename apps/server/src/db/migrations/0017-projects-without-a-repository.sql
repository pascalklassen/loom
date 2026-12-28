-- raises-write-floor
-- A Project may have no git repository: `path`, `path_key` and `base_branch`
-- are then null, all three. SQLite can't take NOT NULL off a column, so the
-- rows move to a new table and the old one stays behind, unread: a migration
-- only adds. An older build expects a repository in every Project, so it may
-- no longer write to this file.
ALTER TABLE projects RENAME TO projects_until_0017;
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT,
  path_key TEXT UNIQUE,
  base_branch TEXT,
  added_at INTEGER NOT NULL,
  setup_command TEXT,
  check_command TEXT,
  CHECK ((path IS NULL) = (path_key IS NULL) AND (path IS NULL) = (base_branch IS NULL))
);
INSERT INTO projects (id, name, path, path_key, base_branch, added_at, setup_command, check_command)
  SELECT id, name, path, path_key, base_branch, added_at, setup_command, check_command
  FROM projects_until_0017;
