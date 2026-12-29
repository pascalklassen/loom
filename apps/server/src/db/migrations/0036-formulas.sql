-- raises-write-floor
-- A Property can be a Formula, which keeps its line in `properties.setup`. It needs no
-- table and no column, and nothing it gives is stored; but an older build doesn't know
-- the type, and fails on the Database that has one, so it may no longer write to this file.
SELECT 1;
