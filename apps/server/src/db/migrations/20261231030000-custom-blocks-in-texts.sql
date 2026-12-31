-- raises-write-floor
-- A Page's text can hold a Custom block, which an older build doesn't know: it fails on that
-- text, so it may no longer write to this file. It needs no table and no column.
SELECT 1;
