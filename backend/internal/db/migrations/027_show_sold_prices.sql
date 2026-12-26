-- Whether a warehouse shows the price of items it has sold (on by default).
ALTER TABLE warehouses ADD COLUMN show_sold_prices BOOLEAN NOT NULL DEFAULT true;
