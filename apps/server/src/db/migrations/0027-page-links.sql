-- Which Page links to which, each pair once: kept with every save of the text it
-- comes from (apps/server/src/pages/save-steps.ts). to_page is no foreign key: a link
-- stays in the text when the Page it leads to is deleted for good. Until now no
-- text had a link to a Page, so there is nothing to fill in.
CREATE TABLE page_links (
  from_page TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  to_page TEXT NOT NULL,
  PRIMARY KEY (from_page, to_page)
) WITHOUT ROWID;
CREATE INDEX page_links_to ON page_links (to_page);
