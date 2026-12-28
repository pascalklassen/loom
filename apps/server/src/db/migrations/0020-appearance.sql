-- raises-write-floor
-- The setting `theme` held light, dark or system. That is the Appearance now,
-- and `theme` is the Theme's id, so an older build, which would write the
-- Appearance as `theme`, may read this file but no longer write to it.
UPDATE settings SET key = 'appearance' WHERE key = 'theme';
