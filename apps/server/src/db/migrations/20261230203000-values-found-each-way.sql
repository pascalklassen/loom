-- Search finds a number and a day however the person has them written: "1.200,5" and
-- "1,200.5", "5 Jan 2027" and "Jan 5, 2027". Rows are looked at again as the server starts.
DELETE FROM search_sources
  WHERE key IN (SELECT 'page:' || page_id FROM property_values
                WHERE property_id IN (SELECT id FROM properties WHERE type IN ('number', 'date')));
