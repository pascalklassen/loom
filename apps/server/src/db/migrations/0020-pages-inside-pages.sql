-- A Page may be in another (parent_id); its project_id and workspace_id are then
-- that one's, kept here too. position orders the Pages of one place, the lowest
-- on top; until now that was the newest. icon is one emoji, or null.
ALTER TABLE pages ADD COLUMN parent_id TEXT REFERENCES pages (id);
ALTER TABLE pages ADD COLUMN position REAL NOT NULL DEFAULT 0;
ALTER TABLE pages ADD COLUMN icon TEXT;
UPDATE pages SET position = -rowid;
CREATE INDEX pages_in_page ON pages (parent_id);
