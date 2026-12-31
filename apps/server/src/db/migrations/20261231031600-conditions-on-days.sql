-- raises-write-floor
-- A View can ask for a week, a month, the year, tomorrow and a day that is picked. It needs no
-- column; but an older build fails on a test it doesn't know, so it may no longer write to this file.
SELECT 1;
