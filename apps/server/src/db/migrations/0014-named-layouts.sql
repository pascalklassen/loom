-- Named layouts: a layout the person saved under a name, restored on any
-- Workspace. The name is the key, so saving under a name in use replaces that
-- layout.
CREATE TABLE named_layouts (
  name TEXT PRIMARY KEY,
  layout TEXT NOT NULL,
  saved_at INTEGER NOT NULL
);
