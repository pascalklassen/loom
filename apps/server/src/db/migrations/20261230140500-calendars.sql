-- raises-write-floor
-- A View can be a calendar, and says in `views.setup`, or in the text of the Page it stands
-- in, which Property its days come from. It needs no table and no column; but an older build
-- doesn't know the layout, and fails on the Database that has such a View, so it may no
-- longer write to this file.
SELECT 1;
