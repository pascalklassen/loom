-- raises-write-floor
-- A removal that failed used to stay `closing`, with its error. It is now
-- `close-failed` (docs/decisions/workspaces.md), a state older builds don't
-- know, so they may read this file but no longer write to it.
UPDATE workspaces SET state = 'close-failed' WHERE state = 'closing' AND last_error IS NOT NULL;
