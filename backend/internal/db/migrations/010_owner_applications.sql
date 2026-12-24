-- A visitor asks to open a store; the main admin approves (creating the warehouse and owner account) or declines.
CREATE TABLE owner_applications (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id   UUID NOT NULL REFERENCES visitors(id) ON DELETE CASCADE,
  store_name   TEXT NOT NULL,
  note         TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at   TIMESTAMPTZ
);
CREATE UNIQUE INDEX owner_applications_one_pending ON owner_applications(visitor_id) WHERE status = 'pending';

-- When the visitor accepted the terms and privacy policy at sign-up (older accounts: unknown).
ALTER TABLE visitors ADD COLUMN terms_accepted_at TIMESTAMPTZ;
