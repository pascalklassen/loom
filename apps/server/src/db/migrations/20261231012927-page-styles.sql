-- How a Page looks (docs/adr/0017-a-page-style-is-values-not-css.md), as JSON; null where that is as the Theme has it.
ALTER TABLE pages ADD COLUMN style TEXT;
