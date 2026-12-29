-- raises-write-floor
-- The Trash has a third kind of entry, 'property', by the Property's own id
-- (src/trash/trash-table.ts). It needs no table and no column, but an older build
-- would show the Property as if it were still there, and fail on its list of the
-- Trash, so it may no longer write to this file.
SELECT 1;
