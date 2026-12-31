-- raises-write-floor
-- A Date can have a reminder that counts back from its own time ("30 minutes before"), and one
-- value can have a reminder of its own. An older build doesn't know either in
-- `properties.setup`, nor the table below, so it may no longer write to this file.

-- What was said, so that nothing is said twice; in place of `reminders_said`, which told a
-- reminder by its days and its time. By its moment, a row that is moved to a later time on the
-- same day is reminded of anew. It is let go once its day is over.
CREATE TABLE reminders_given (
  property_id TEXT NOT NULL,
  page_id TEXT NOT NULL,
  day TEXT NOT NULL,
  -- When it was due, by the clock where Loom runs: "2027-01-05T09:00".
  moment TEXT NOT NULL,
  -- 1 once the person has seen it.
  seen INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (property_id, page_id, day, moment)
);
INSERT INTO reminders_given (property_id, page_id, day, moment, seen)
SELECT property_id, page_id, day, date(day, '-' || before || ' days') || 'T' || at, seen
FROM reminders_said;
DELETE FROM reminders_said;

-- It is looked every minute for the Dates that say more than a day, and there are few of them
-- among many values.
CREATE INDEX dates_with_times ON property_values (property_id, value)
WHERE value GLOB '"[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9][T /]*';
