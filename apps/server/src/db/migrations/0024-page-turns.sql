-- The Session's turn a change to a Page was made in, or a deletion: one turn's
-- changes are found by it, for one Undo of them all. Null for whatever wasn't
-- made in a turn, and for what was kept before this.
ALTER TABLE page_changes ADD COLUMN turn TEXT;
CREATE INDEX page_changes_of_turn ON page_changes (turn, id) WHERE turn IS NOT NULL;
ALTER TABLE trash ADD COLUMN turn TEXT;
