-- raises-write-floor
-- A calendar can show a week with its hours. That needs no column; but an older build
-- doesn't know the setting and would drop it as it writes, so it may no longer write to
-- this file.
SELECT 1;
