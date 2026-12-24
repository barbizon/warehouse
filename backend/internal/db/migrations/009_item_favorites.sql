-- Hearts on items. Kept per device (a random id the browser makes), so no sign-in is needed.
CREATE TABLE item_favorites (
  item_id    UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  device_id  UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, device_id)
);
