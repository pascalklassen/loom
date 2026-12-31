-- raises-write-floor
-- A table can wrap the words of a column. It needs no column of its own; but an older build would
-- drop it from a View it changes, so it may no longer write to this file.
SELECT 1;
