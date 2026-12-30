-- raises-write-floor
-- A Date can say when Loom reminds of a row's day. That is in `properties.setup`, with what
-- else a Property is set up with, and an older build doesn't know a change to it, so it may
-- no longer write to this file.

-- Until when it was looked for what is due, by the clock where Loom runs ("2027-01-05T09:00"):
-- what became due since then was missed. One row at most.
CREATE TABLE reminders_looked (
  only_one INTEGER PRIMARY KEY CHECK (only_one = 1),
  until TEXT NOT NULL
);
-- What was said, so that nothing is said twice. It is let go once its day is over.
CREATE TABLE reminders_said (
  property_id TEXT NOT NULL,
  page_id TEXT NOT NULL,
  day TEXT NOT NULL,
  -- Which reminder it was: so many days before, and at which time.
  before INTEGER NOT NULL,
  at TEXT NOT NULL,
  -- 1 once the person has seen it.
  seen INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (property_id, page_id, day, before, at)
);
