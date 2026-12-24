-- Owners can turn off visitor questions on an item or a sale; visitors can ask about a sale too.
ALTER TABLE inventory_items ADD COLUMN questions_allowed BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE opening_events ADD COLUMN questions_allowed BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE item_requests ADD COLUMN event_id UUID REFERENCES opening_events(id) ON DELETE SET NULL;
CREATE INDEX item_requests_event_idx ON item_requests(event_id);
