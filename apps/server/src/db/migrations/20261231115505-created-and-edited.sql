-- raises-write-floor
-- A Property can say when a row was made or last changed, which its Page has already. It needs
-- no column; but an older build fails on a type it doesn't know, so it may no longer write to
-- this file.
SELECT 1;
