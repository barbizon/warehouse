-- A sale without a start time is a standing sale: always on until the owner ends it.
ALTER TABLE opening_events ALTER COLUMN starts_at DROP NOT NULL;
