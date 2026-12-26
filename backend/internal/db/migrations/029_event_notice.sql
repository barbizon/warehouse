-- A post that is a message (e.g. looking for resellers) rather than a sale; shown highlighted.
ALTER TABLE opening_events ADD COLUMN notice BOOLEAN NOT NULL DEFAULT false;
UPDATE opening_events SET notice = true WHERE id = '58cffb63-cec8-4b8b-8a7f-fc186261e36c';
