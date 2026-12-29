-- The text of the PDFs among the Attachments (apps/server/src/attachments/attachment-texts.ts),
-- taken out once for Claude's Read and for Search, in parts of the length Read gives
-- at once. A row in `attachment_texts` says that one was looked at and what came of
-- it, so that one that can't be read isn't tried again.
CREATE TABLE attachment_texts (
  attachment_id TEXT PRIMARY KEY,
  -- 'text', 'no-text', 'locked', 'broken' or 'too-much'; 'other' for what is no PDF.
  outcome TEXT NOT NULL,
  -- Whether the text stops before the PDF does.
  cut INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE attachment_text_parts (
  attachment_id TEXT NOT NULL,
  -- From 0 on, as in its rows of the index.
  part INTEGER NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (attachment_id, part)
);

-- The Attachments in each Page as it is now, kept with its text. Search finds a PDF
-- through these alone, and a Session sees an Attachment only through them.
CREATE TABLE page_attachments (
  page_id TEXT NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
  attachment_id TEXT NOT NULL,
  PRIMARY KEY (page_id, attachment_id)
) WITHOUT ROWID;
CREATE INDEX page_attachments_by_attachment ON page_attachments (attachment_id);
-- Pages that hold one already are looked at again as the server starts.
DELETE FROM search_sources
  WHERE key IN (SELECT 'page:' || id FROM pages WHERE doc LIKE '%"picture"%' OR doc LIKE '%"file"%');

-- In Search's index a PDF is a source of its own, 'attachment:' and its id, with a row
-- for each part. All of it goes with the Attachment.
CREATE TRIGGER texts_forget_attachment AFTER DELETE ON attachments BEGIN
  DELETE FROM attachment_texts WHERE attachment_id = old.id;
  DELETE FROM attachment_text_parts WHERE attachment_id = old.id;
  DELETE FROM search_sources WHERE key = 'attachment:' || old.id;
END;
