-- Plan definitions the main admin edits. Moving a warehouse to a plan copies these values onto the
-- warehouse, so later edits to a plan do not change warehouses already on it.
CREATE TABLE plans (
  key TEXT PRIMARY KEY CHECK (key IN ('free', 'basic', 'pro')),
  sort INT NOT NULL,
  price INT NOT NULL CHECK (price >= 0),
  max_active_items INT NOT NULL,
  max_active_sales INT NOT NULL,
  items_per_month INT NOT NULL,
  sales_per_month INT NOT NULL,
  photos_per_post INT NOT NULL CHECK (photos_per_post BETWEEN 1 AND 12),
  hours BOOLEAN NOT NULL,
  news BOOLEAN NOT NULL
);
INSERT INTO plans VALUES
  ('free', 1, 0, 5, 1, 5, 1, 1, false, false),
  ('basic', 2, 29, 30, 2, 30, 4, 5, true, true),
  ('pro', 3, 79, 200, 5, 150, 12, 12, true, true);

-- Features a warehouse may use (copied from its plan; the main admin can change them per warehouse).
ALTER TABLE warehouses ADD COLUMN allow_hours BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE warehouses ADD COLUMN allow_news BOOLEAN NOT NULL DEFAULT true;
