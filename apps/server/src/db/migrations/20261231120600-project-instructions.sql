-- What the person wants Claude to keep to in every chat of a Project, in their words;
-- null for nothing.
ALTER TABLE projects ADD COLUMN instructions TEXT;
