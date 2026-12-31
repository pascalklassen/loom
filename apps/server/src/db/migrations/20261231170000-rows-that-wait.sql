-- raises-write-floor
-- A Database may say how its rows wait for each other (docs/adr/0022). An older build
-- would leave that out of its setup, and move no row along.
SELECT 1;
