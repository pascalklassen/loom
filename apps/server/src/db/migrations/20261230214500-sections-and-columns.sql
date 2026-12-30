-- raises-write-floor
-- A Page's text can have sections that fold and columns. They are in the text itself and need
-- no column here; but an older build doesn't know these blocks and can't read a text that has
-- them, so it may no longer write to this file.
SELECT 1;
