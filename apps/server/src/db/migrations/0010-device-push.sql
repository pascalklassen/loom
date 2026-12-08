-- Web Push (plan step 6.9, docs/decisions/notifications.md): a Device's push
-- subscription lives on its row, so revoking the Device drops it too. All
-- three are set together, or all are null.
ALTER TABLE devices ADD COLUMN push_endpoint TEXT;
ALTER TABLE devices ADD COLUMN push_p256dh TEXT;
ALTER TABLE devices ADD COLUMN push_auth TEXT;
