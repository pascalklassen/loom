-- raises-write-floor
-- A Template is a Page beside the others (docs/adr/0008-pages-live-in-looms-database.md):
-- here is the id of the nearest one that a Page is itself, or is in. An older build
-- would show Templates among the rows, and put new Pages in one without saying so, so
-- it may no longer write to this file. Which one every new row of a Database starts from
-- is in `databases.setup`.
ALTER TABLE pages ADD COLUMN template TEXT;
CREATE INDEX pages_template ON pages (template) WHERE template IS NOT NULL;
