-- Projects: git repositories Loom works in (plan step 3.4).
-- `path_key` is the path as compared: lower case on Windows, whose paths
-- ignore case, so one repository can't be added twice.
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  path_key TEXT NOT NULL UNIQUE,
  base_branch TEXT NOT NULL,
  added_at INTEGER NOT NULL
);
