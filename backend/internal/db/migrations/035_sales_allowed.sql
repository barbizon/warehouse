-- Whether owners may post sales; off means items only.
INSERT INTO site_settings (key, value) VALUES ('sales', 'on');
-- What each plan lets an owner post, copied onto its warehouses like the other features.
ALTER TABLE plans ADD COLUMN sales BOOLEAN NOT NULL DEFAULT true, ADD COLUMN items BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE warehouses ADD COLUMN allow_sales BOOLEAN NOT NULL DEFAULT true, ADD COLUMN allow_items BOOLEAN NOT NULL DEFAULT true;
