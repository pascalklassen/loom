-- Which Page links to which Workspace or chat, each pair once: kept like page_links
-- (apps/server/src/pages/save-steps.ts), so that Search finds a Page by the names
-- these links show. to_id is the id of either, and no foreign key: the link stays
-- when what it leads to is deleted for good. A link to a file has its name in the
-- text itself. Until now no text had such a link, so there is nothing to fill in.
CREATE TABLE page_work_links (
  from_page TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  to_id TEXT NOT NULL,
  PRIMARY KEY (from_page, to_id)
) WITHOUT ROWID;
CREATE INDEX page_work_links_to ON page_work_links (to_id);
