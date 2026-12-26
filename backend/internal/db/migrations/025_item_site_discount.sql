-- A percent off an item for visitors who show the item on the site to the seller.
ALTER TABLE inventory_items ADD COLUMN site_discount INT NOT NULL DEFAULT 0 CHECK (site_discount BETWEEN 0 AND 90);
