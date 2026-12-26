-- The main admin can lock any account: a locked account cannot sign in and its sessions stop working.
ALTER TABLE visitors ADD COLUMN locked BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE staff_accounts ADD COLUMN locked BOOLEAN NOT NULL DEFAULT false;
