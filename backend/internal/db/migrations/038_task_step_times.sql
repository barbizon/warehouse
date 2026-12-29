-- A step runs from a time to a time. A date already set becomes that working day in Israel.
ALTER TABLE task_steps ADD COLUMN starts_at TIMESTAMPTZ, ADD COLUMN ends_at TIMESTAMPTZ;
UPDATE task_steps SET starts_at = (due_date + TIME '09:00') AT TIME ZONE 'Asia/Jerusalem',
    ends_at = (due_date + TIME '18:00') AT TIME ZONE 'Asia/Jerusalem' WHERE due_date IS NOT NULL;
ALTER TABLE task_steps DROP COLUMN due_date;
