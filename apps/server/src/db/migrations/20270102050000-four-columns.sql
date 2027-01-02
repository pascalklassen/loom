-- raises-write-floor
-- Four columns can stand side by side in a Page's text, and a figure can say how wide it is. Both
-- need no column here; but an older build takes at most three and can't read a text with four, so
-- it may no longer write to this file.
SELECT 1;
