-- A warehouse's own logo (an uploaded image path, or empty for the default icon).
ALTER TABLE warehouses ADD COLUMN logo_url TEXT NOT NULL DEFAULT '';
