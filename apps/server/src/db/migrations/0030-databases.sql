-- raises-write-floor
-- Databases (apps/server/src/databases): a Page with a row here is one, and the
-- Pages directly in it are its rows. What SQL never asks about is JSON in
-- `setup` (`property` and `view` in packages/contract/src/database-setup.ts). An
-- older build would show a Database as an empty Page and let the person write in
-- it, so it may no longer write to this file.
CREATE TABLE databases (
  page_id TEXT PRIMARY KEY REFERENCES pages (id) ON DELETE CASCADE,
  setup TEXT NOT NULL
);
-- `taken_back` is 1 while an Undo of its making stands: it is shown nowhere, and
-- keeps its values for the Redo.
CREATE TABLE properties (
  id TEXT PRIMARY KEY,
  database_id TEXT NOT NULL REFERENCES databases (page_id) ON DELETE CASCADE,
  position REAL NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  setup TEXT NOT NULL,
  taken_back INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX properties_of_database ON properties (database_id);
CREATE TABLE views (
  id TEXT PRIMARY KEY,
  database_id TEXT NOT NULL REFERENCES databases (page_id) ON DELETE CASCADE,
  position REAL NOT NULL,
  name TEXT NOT NULL,
  setup TEXT NOT NULL
);
CREATE INDEX views_of_database ON views (database_id);
-- What a Page holds for a Property, as JSON (`storedValue`); an empty value has no
-- row. Of a Page that isn't in the Property's Database any more it is kept, and
-- shown again once the Page is moved back.
CREATE TABLE property_values (
  page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  property_id TEXT NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
  value TEXT NOT NULL,
  PRIMARY KEY (page_id, property_id)
) WITHOUT ROWID;
CREATE INDEX values_of_property ON property_values (property_id);
-- A Database may hold thousands of rows, and each new one goes on top of them.
CREATE INDEX pages_in_order ON pages (parent_id, position);
