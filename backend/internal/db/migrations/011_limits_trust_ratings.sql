-- Posting limits: platform defaults (one row), with optional per-warehouse overrides (NULL = default).
CREATE TABLE platform_limits (
  id               INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  max_active_items INT NOT NULL DEFAULT 30 CHECK (max_active_items >= 0),
  max_active_sales INT NOT NULL DEFAULT 3  CHECK (max_active_sales >= 0),
  items_per_month  INT NOT NULL DEFAULT 50 CHECK (items_per_month >= 0),
  sales_per_month  INT NOT NULL DEFAULT 4  CHECK (sales_per_month >= 0)
);
INSERT INTO platform_limits DEFAULT VALUES;

ALTER TABLE warehouses
  ADD COLUMN max_active_items INT CHECK (max_active_items >= 0),
  ADD COLUMN max_active_sales INT CHECK (max_active_sales >= 0),
  ADD COLUMN items_per_month  INT CHECK (items_per_month >= 0),
  ADD COLUMN sales_per_month  INT CHECK (sales_per_month >= 0),
  -- Trusted sellers get a badge and no posting limits. Only the main admin sets it.
  ADD COLUMN trusted BOOLEAN NOT NULL DEFAULT false;

-- One star rating (1-5) per person per warehouse; they can change it.
CREATE TABLE warehouse_ratings (
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  visitor_id   UUID NOT NULL REFERENCES visitors(id) ON DELETE CASCADE,
  stars        INT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (warehouse_id, visitor_id)
);
