-- Paused replaces cancelled.
ALTER TABLE task_steps DROP CONSTRAINT task_steps_status_check;
UPDATE task_steps SET status='paused' WHERE status='cancelled';
UPDATE task_updates SET status='paused' WHERE status='cancelled';
ALTER TABLE task_steps ADD CONSTRAINT task_steps_status_check CHECK (status IN ('todo', 'doing', 'paused', 'done'));
