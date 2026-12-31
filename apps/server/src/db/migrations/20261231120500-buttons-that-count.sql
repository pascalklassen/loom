-- raises-write-floor
-- A Button and a rule can set a day so many days on, and add to a number. That needs no
-- column; but an older build doesn't know either and would drop it as it writes, so it may
-- no longer write to this file.
SELECT 1;
