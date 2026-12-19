-- What a check checked: the git tree of the Worktree's files when the run
-- started, committed or not. Landing needs a passing check of the tree it
-- lands. Null for setup runs.
ALTER TABLE command_runs ADD COLUMN tree TEXT;
