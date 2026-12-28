-- Users without a warehouse can post items. Each gets a hidden seller warehouse on their first item,
-- and their items are public only after the main admin approves them. Replaces the items-only switch.
DELETE FROM site_settings WHERE key='sales';
INSERT INTO site_settings (key, value) VALUES ('user_items', 'off');
ALTER TABLE warehouses ADD COLUMN seller_id UUID UNIQUE REFERENCES visitors(id) ON DELETE CASCADE;
ALTER TABLE inventory_items ADD COLUMN approval TEXT NOT NULL DEFAULT 'approved' CHECK (approval IN ('pending', 'approved', 'declined')),
  ADD COLUMN decline_reason TEXT NOT NULL DEFAULT '', ADD COLUMN reason_sent BOOLEAN NOT NULL DEFAULT false;
