-- The Session whose turn took this Page out of the Trash, if it did: the turn's Undo puts
-- it back there. `change_id` is the Page's newest change then, so that what anyone writes in
-- it after that is seen.
ALTER TABLE turn_undos ADD COLUMN restored_by TEXT;
