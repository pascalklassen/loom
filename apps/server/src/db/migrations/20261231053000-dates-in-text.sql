-- raises-write-floor
-- A Page's text can have Dates among its words, each with a reminder of its own. An older
-- build doesn't know them and can't read a text that has one, so it may no longer write to
-- this file.

-- Those that remind, by their value (docs/adr/0018): kept with every save of the text they are
-- in (apps/server/src/pages/save-steps.ts), so that nobody has to read all texts each minute.
CREATE TABLE text_reminders (
  page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  value TEXT NOT NULL,
  PRIMARY KEY (page_id, value)
) WITHOUT ROWID;
