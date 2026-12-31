-- Whether the person locked a Page: its title, its look and its text stay as they are until it
-- is unlocked. It is no part of what the Page says, so page_changes and page_versions don't
-- have it.
ALTER TABLE pages ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;
