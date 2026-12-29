-- The pictures and files that go with a Workspace's first message, which is sent once
-- its Worktree is there. NULL when there are none.
ALTER TABLE workspaces ADD COLUMN prompt_attachments TEXT;
