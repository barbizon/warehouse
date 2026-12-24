-- How many photos one item or sale may have (default for all, optional per-warehouse override).
ALTER TABLE platform_limits ADD COLUMN photos_per_post INT NOT NULL DEFAULT 5 CHECK (photos_per_post BETWEEN 1 AND 12);
ALTER TABLE warehouses ADD COLUMN photos_per_post INT CHECK (photos_per_post BETWEEN 1 AND 12);
