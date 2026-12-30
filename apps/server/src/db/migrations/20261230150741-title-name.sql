-- raises-write-floor
-- The column of a Database's titles can have another name, which is kept in
-- `databases.setup` and needs no column; but an older build doesn't know that change in a
-- Page's history and fails on it, so it may no longer write to this file.
SELECT 1;
