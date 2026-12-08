-- What a check checked (plan step 5.5): the git tree of the Worktree's files
-- when the run started, committed or not. Landing needs a passing check of
-- the tree it lands (plan step 5.6). Null for setup runs.
ALTER TABLE command_runs ADD COLUMN tree TEXT;
