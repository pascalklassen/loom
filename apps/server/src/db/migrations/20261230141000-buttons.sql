-- raises-write-floor
-- A Property can be a Button, which keeps what it sets in `properties.setup`. No row holds
-- anything for it; but an older build doesn't know the type, and fails on the Database that
-- has one, so it may no longer write to this file.
SELECT 1;
