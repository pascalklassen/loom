-- raises-write-floor
-- A View can be figures, and a Number can have a bar. Both are in the setups that are there
-- already, and need no column; but an older build fails on a layout it doesn't know, and
-- would drop a bar with the next change of its Property, so it may no longer write to this file.
SELECT 1;
