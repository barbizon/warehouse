-- Sales without dates are a paid feature: off on the Free plan, on for the others.
ALTER TABLE plans ADD COLUMN standing BOOLEAN NOT NULL DEFAULT true;
UPDATE plans SET standing=false WHERE key='free';
ALTER TABLE warehouses ADD COLUMN allow_standing BOOLEAN NOT NULL DEFAULT true;
UPDATE warehouses SET allow_standing=false WHERE plan='free';
