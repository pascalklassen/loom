-- raises-write-floor
-- A Page's text can have synced blocks, which other Pages have as well
-- (docs/adr/0021-a-synced-block-stands-in-full-in-every-page.md). An older build doesn't know
-- them: it can't read a text that has one, and would change it in one Page alone, so it may no
-- longer write to this file.

-- Which texts have which, kept with every save (apps/server/src/pages/save-steps.ts).
CREATE TABLE page_synced (
  id TEXT NOT NULL,
  page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  PRIMARY KEY (id, page_id)
) WITHOUT ROWID;
CREATE INDEX page_synced_by_page ON page_synced (page_id);

-- The synced block that a Date stands in, unless the text has the same one outside of it too:
-- it reminds once, and not for each Page.
ALTER TABLE text_reminders ADD COLUMN synced TEXT;
