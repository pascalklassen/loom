-- Whether a Page takes all the width there is, not a column's. It is how the Page is
-- shown and no part of what it says, so page_changes and page_versions don't have it.
ALTER TABLE pages ADD COLUMN wide INTEGER NOT NULL DEFAULT 0;
