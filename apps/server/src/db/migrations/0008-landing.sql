-- How a task landed (plan step 5.6, docs/decisions/landing.md): JSON in the
-- contract's `taskLanding` shape, null until it has.
ALTER TABLE tasks ADD COLUMN landing TEXT;
