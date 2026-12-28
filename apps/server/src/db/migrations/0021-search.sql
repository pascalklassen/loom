-- Search's index of what Pages and chats say (apps/server/src/search). `text` is
-- folded (`fold` in packages/contract/src/search-match.ts), so an umlaut or a
-- capital is no difference here either. Each source has a number, and its rows
-- the ids from number * 2^20 on: a Page one row, a chat one for each message, at
-- its place in the Transcript.
--
-- The server fills it, also with what was here before. `upto` says how far: a
-- Page's version, or the last entry of a chat's Transcript that was looked at.
-- What is further on is indexed as the server starts, so emptying both tables in
-- a later migration has everything indexed again.
CREATE VIRTUAL TABLE search_index USING fts5(text, tokenize = 'trigram case_sensitive 1');
CREATE TABLE search_sources (
  number INTEGER PRIMARY KEY,
  -- 'page:' or 'chat:' and its id.
  key TEXT NOT NULL UNIQUE,
  upto INTEGER NOT NULL
);
-- What is deleted for good leaves the index with it.
CREATE TRIGGER search_forgets_source AFTER DELETE ON search_sources BEGIN
  DELETE FROM search_index WHERE rowid BETWEEN old.number * 1048576 AND old.number * 1048576 + 1048575;
END;
CREATE TRIGGER search_forgets_page AFTER DELETE ON pages BEGIN
  DELETE FROM search_sources WHERE key = 'page:' || old.id;
END;
CREATE TRIGGER search_forgets_chat AFTER DELETE ON sessions BEGIN
  DELETE FROM search_sources WHERE key = 'chat:' || old.id;
END;
