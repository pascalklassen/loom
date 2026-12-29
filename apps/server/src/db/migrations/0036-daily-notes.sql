-- Which Database keeps the daily notes, one at most, and which of its Properties is
-- their day (src/daily-notes). Without a row the person has yet to pick a Project; it
-- goes with the Database when that is deleted for good.
CREATE TABLE daily_notes (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  database_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  day_property TEXT NOT NULL
);
