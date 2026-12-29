-- How to put back the status of the Task a Workspace was started from, as JSON (`Moved` in
-- apps/server/src/workspaces/source-task.ts). NULL when Loom moved nothing as the
-- Workspace started, and once it landed or ended: then nothing goes back.
ALTER TABLE workspaces ADD COLUMN moved_task TEXT;
