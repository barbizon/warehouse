-- Why the main admin declined a request, and whether the person who asked is told the reason.
ALTER TABLE owner_applications ADD COLUMN decline_reason TEXT NOT NULL DEFAULT '', ADD COLUMN reason_sent BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE plan_requests ADD COLUMN decline_reason TEXT NOT NULL DEFAULT '', ADD COLUMN reason_sent BOOLEAN NOT NULL DEFAULT false;
