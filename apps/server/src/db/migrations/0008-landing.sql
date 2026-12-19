-- How a task landed: JSON in the contract's `taskLanding` shape, null until it
-- has.
ALTER TABLE tasks ADD COLUMN landing TEXT;
