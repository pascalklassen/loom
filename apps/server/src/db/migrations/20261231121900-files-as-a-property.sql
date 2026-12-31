-- raises-write-floor
-- A Property can hold files. That needs no column; but an older build fails on a type it
-- doesn't know, and would remove an Attachment that only a row holds, so it may no longer
-- write to this file.
SELECT 1;
