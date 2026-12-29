-- Whether the person wrote a Workspace's Result: then nothing Claude writes takes its
-- place, also when the Workspace lands again.
ALTER TABLE workspaces ADD COLUMN result_by_person INTEGER NOT NULL DEFAULT 0;
