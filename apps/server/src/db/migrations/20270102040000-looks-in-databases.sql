-- raises-write-floor
-- A Page's style can also say how charts, buttons and the rows of tables look. It needs no column
-- here; but an older build doesn't know these parts and can't read a Version that changed one, so
-- it may no longer write to this file.
SELECT 1;
