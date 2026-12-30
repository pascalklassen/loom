-- raises-write-floor
-- A View can ask how large a number is, put its rows in groups and work out totals. All of
-- it is in `views.setup`, and needs no column; but an older build doesn't know the new
-- conditions and fails on a View that has one, so it may no longer write to this file.
SELECT 1;
