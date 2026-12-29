-- The quick notes that were written (src/quick-notes), by the id each got on the device
-- it was typed on: one that is sent again, because its answer was lost, is known by it
-- and not written twice. A device can keep one for weeks, so a row stays for good. It
-- outlives its Page, or a note sent again would bring back what the person deleted.
CREATE TABLE quick_notes (
  id TEXT PRIMARY KEY,
  -- The day's note, or the Task.
  page_id TEXT NOT NULL,
  -- The day it went to; null for a Task.
  day TEXT,
  -- The Database a Task was made in; null for a note. The newest one is offered next.
  database_id TEXT,
  taken_at INTEGER NOT NULL
);
