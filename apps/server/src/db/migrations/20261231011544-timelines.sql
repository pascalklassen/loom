-- raises-write-floor
-- A View can be a timeline. It needs no column; but an older build fails on a layout it
-- doesn't know, so it may no longer write to this file.
SELECT 1;
