-- raises-write-floor
-- An ID gives each row of its Database a number, which no other row there ever gets, not even
-- once the first is gone for good: so the last one given is kept beside what the rows hold.
-- An older build doesn't know the type and would give a new row none, so it may no longer
-- write to this file.
CREATE TABLE last_ids (
  property_id TEXT PRIMARY KEY REFERENCES properties (id) ON DELETE CASCADE,
  last INTEGER NOT NULL
) WITHOUT ROWID;
-- However a number comes to a row: given, copied with its Database, or back with an Undo.
CREATE TRIGGER id_given AFTER INSERT ON property_values
  WHEN (SELECT type FROM properties WHERE id = new.property_id) = 'id'
BEGIN
  INSERT INTO last_ids (property_id, last) VALUES (new.property_id, CAST(new.value AS INTEGER))
    ON CONFLICT (property_id) DO UPDATE SET last = max(last, excluded.last);
END;
