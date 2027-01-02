-- raises-write-floor
-- Words in a Page's text can have a look of the Page's own, and its style can say more of a look:
-- all of a color, a gradient, corners, a shadow, a font, a size. They are in the text and in the
-- style and need no column here; but an older build doesn't know them and can't read a Page that
-- has them, so it may no longer write to this file.
SELECT 1;
