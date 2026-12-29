-- raises-write-floor
-- A row links to other Pages by a Pages Property too, not only in its text, and each of
-- the two is kept without looking at the other (apps/server/src/pages/save-steps.ts):
-- a pair is there while at least one says so. An older build knows neither the new
-- types of Properties nor their values, so it may no longer write to this file.
ALTER TABLE page_links ADD COLUMN in_text INTEGER NOT NULL DEFAULT 1;
ALTER TABLE page_links ADD COLUMN in_values INTEGER NOT NULL DEFAULT 0;
