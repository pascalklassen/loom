-- A Workspace is made from a Source, a branch or a name (docs/adr/0002).
-- `base_ref` is the ref a Worktree started from: origin's copy of its base
-- branch, or the local branch; null on older rows, which started from the
-- local branch. `owns_branch` is 0 for a branch the person had before, which
-- Loom never deletes. A Workspace's `source` is its issue or PR, as JSON.
ALTER TABLE worktrees ADD COLUMN base_ref TEXT;
ALTER TABLE worktrees ADD COLUMN owns_branch INTEGER NOT NULL DEFAULT 1;
ALTER TABLE workspaces ADD COLUMN source TEXT;
