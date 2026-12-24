-- An owner can run several warehouses. staff_accounts.warehouse_id stays as the one the owner is working on now.
CREATE TABLE staff_warehouses (
  staff_id     UUID NOT NULL REFERENCES staff_accounts(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (staff_id, warehouse_id)
);
INSERT INTO staff_warehouses(staff_id, warehouse_id) SELECT id, warehouse_id FROM staff_accounts WHERE role = 'owner';

-- How many warehouses an owner may run: a platform default, a plan value, and a per-warehouse value.
ALTER TABLE platform_limits ADD COLUMN max_warehouses INT NOT NULL DEFAULT 1 CHECK (max_warehouses >= 1);
ALTER TABLE plans ADD COLUMN max_warehouses INT NOT NULL DEFAULT 1 CHECK (max_warehouses >= 1);
UPDATE plans SET max_warehouses = 2 WHERE key = 'basic';
UPDATE plans SET max_warehouses = 5 WHERE key = 'pro';
ALTER TABLE warehouses ADD COLUMN max_warehouses INT CHECK (max_warehouses >= 1);
UPDATE warehouses w SET max_warehouses = p.max_warehouses FROM plans p WHERE p.key = w.plan;
