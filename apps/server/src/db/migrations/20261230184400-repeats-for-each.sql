-- raises-write-floor
-- A Template can make rows for each row of another Database (docs/adr/0011), so what is kept
-- of its days is kept for each of those. An older build knows one row for a day, and may no
-- longer write to this file. What was kept before stays beside it, as a key can't be changed.

ALTER TABLE repeats RENAME TO repeats_until_for_each;
CREATE TABLE repeats (
  template_id TEXT NOT NULL,
  -- The row of the other Database, or '' where it makes rows of its own.
  for_page TEXT NOT NULL,
  looked_on TEXT NOT NULL,
  PRIMARY KEY (template_id, for_page)
);
INSERT INTO repeats SELECT template_id, '', looked_on FROM repeats_until_for_each;

ALTER TABLE repeated_rows RENAME TO repeated_rows_until_for_each;
CREATE TABLE repeated_rows (
  template_id TEXT NOT NULL,
  for_page TEXT NOT NULL,
  day TEXT NOT NULL,
  page_id TEXT NOT NULL,
  state TEXT NOT NULL,
  made_with TEXT,
  PRIMARY KEY (template_id, for_page, day)
);
INSERT INTO repeated_rows
SELECT template_id, '', day, page_id, state, made_with FROM repeated_rows_until_for_each;
CREATE INDEX repeated_rows_of_page ON repeated_rows (page_id);
