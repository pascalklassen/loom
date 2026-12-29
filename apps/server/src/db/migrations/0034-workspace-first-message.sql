-- What goes with a Workspace's first message, which is sent once its Worktree is there:
-- pictures and files, and the Pages it mentions with the words of Pages beside it. NULL
-- when there are none.
ALTER TABLE workspaces ADD COLUMN prompt_attachments TEXT;
ALTER TABLE workspaces ADD COLUMN prompt_from_pages TEXT;
