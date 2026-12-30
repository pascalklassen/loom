-- raises-write-floor
-- A View can have rules that colour its rows. They are in `views.setup`, or in the text of
-- the Page it stands in, and need no column; but an older build doesn't know them and would
-- drop them with the next change of the View, so it may no longer write to this file.
SELECT 1;
