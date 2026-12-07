-- Settings (plan step 3.6): one row per setting, its value as JSON. A build
-- ignores keys it doesn't know and reads a value it can't parse as the
-- default, so builds of any age can share the table.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
