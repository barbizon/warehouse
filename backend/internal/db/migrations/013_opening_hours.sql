-- Weekly opening hours of a warehouse. weekday: 0 = Sunday ... 6 = Saturday (Israel time).
CREATE TABLE warehouse_hours (
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  opens TIME NOT NULL,
  closes TIME NOT NULL CHECK (closes > opens),
  PRIMARY KEY (warehouse_id, weekday, opens)
);
