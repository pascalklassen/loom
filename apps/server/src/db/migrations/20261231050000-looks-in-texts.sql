-- raises-write-floor
-- A Page's text can hold blocks in a box with a look of the Page's own (`styled`), and its
-- style has parts an older build doesn't know: it fails on either, so it may no longer write
-- to this file. It needs no table and no column.
SELECT 1;
