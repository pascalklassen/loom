-- raises-write-floor
-- A line of a View's filter can be a group of conditions with an "all" or "any" of its own. It
-- needs no column of its own; but an older build can't read such a View, so it may no longer
-- write to this file.
SELECT 1;
