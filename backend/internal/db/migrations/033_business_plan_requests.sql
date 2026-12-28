-- Business switch: off = owners ask the main admin for more quota; on = they are offered plan upgrades.
INSERT INTO site_settings (key, value) VALUES ('business', 'off');

-- The periods each plan is offered for. price is the total for that period.
CREATE TABLE plan_periods (
  plan_key TEXT NOT NULL REFERENCES plans(key) ON DELETE CASCADE,
  months   INT NOT NULL CHECK (months IN (1, 3, 6, 12)),
  price    INT NOT NULL CHECK (price BETWEEN 0 AND 100000),
  PRIMARY KEY (plan_key, months)
);
INSERT INTO plan_periods (plan_key, months, price) SELECT key, 1, price FROM plans;

-- An owner's request for more quota, a plan or a custom plan.
CREATE TABLE plan_requests (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  staff_id     UUID NOT NULL REFERENCES staff_accounts(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('quota', 'plan', 'custom')),
  plan_key     TEXT REFERENCES plans(key),
  months       INT,
  price        INT,
  limit_key    TEXT NOT NULL DEFAULT '',
  note         TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at   TIMESTAMPTZ
);
CREATE UNIQUE INDEX plan_requests_one_pending ON plan_requests(warehouse_id) WHERE status = 'pending';

-- The period of an approved plan request. Stored and shown only; nothing happens when it passes.
ALTER TABLE warehouses ADD COLUMN plan_months INT, ADD COLUMN plan_until TIMESTAMPTZ;
