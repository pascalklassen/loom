-- Whether a Page is a Custom block, which shows what the code in its text draws. A Page is
-- made as one and stays one, so page_changes and page_versions don't have it.
ALTER TABLE pages ADD COLUMN block INTEGER NOT NULL DEFAULT 0;
