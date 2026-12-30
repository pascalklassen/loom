-- How much a Session's agent reasons, and one's that starts in a Workspace: a level the
-- person picked, or null for what the agent's own settings say.
ALTER TABLE sessions ADD COLUMN reasoning TEXT;
ALTER TABLE workspaces ADD COLUMN reasoning TEXT;
