-- Of a Page that a turn gave all the width, or took it from: how it was shown before, and
-- the Session whose turn that was. How a Page is shown is no change of the Page itself, so
-- nothing else knows it for the turn's Undo.
ALTER TABLE turn_undos ADD COLUMN wide_before INTEGER;
ALTER TABLE turn_undos ADD COLUMN wide_by TEXT;
