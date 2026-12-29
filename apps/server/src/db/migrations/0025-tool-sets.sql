-- Which tools a Session's agent has, fixed when it starts: until now a Session
-- needed a repository, and each had everything.
ALTER TABLE sessions ADD COLUMN tool_set TEXT NOT NULL DEFAULT 'everything';
