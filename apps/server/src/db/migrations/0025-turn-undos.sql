-- Undo of what a Session's turn changed in Pages (apps/server/src/undo): a row
-- for each Page of a turn that was ever undone. Every Undo and Redo changes the
-- Page in a turn of its own (page_changes.turn), and `undos` names these in
-- order, as JSON, so that the next one knows which changes were Loom's.
CREATE TABLE turn_undos (
  turn TEXT NOT NULL,
  page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  -- When the turn first changed a Page: Undo and Redo end 30 days later.
  turn_at INTEGER NOT NULL,
  -- 1 while it is undone, 0 once it was done again.
  undone INTEGER NOT NULL,
  undos TEXT NOT NULL,
  -- 1 when the turn had put the Page into the Trash.
  deleted INTEGER NOT NULL,
  -- The Page's newest change after the last Undo or Redo.
  change_id INTEGER NOT NULL,
  PRIMARY KEY (turn, page_id)
);
CREATE INDEX turn_undos_by_page ON turn_undos (page_id);
