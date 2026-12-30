-- raises-write-floor
-- A Property can be hidden on the pages of its rows. That is in its `setup` and needs no
-- column; but an older build doesn't know this change in a Page's history and fails on it, so
-- it may no longer write to this file.
SELECT 1;
