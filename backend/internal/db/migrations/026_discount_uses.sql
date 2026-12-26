-- Visitors may tap "I used the site discount" on an item; the owner sees how many did.
CREATE TABLE discount_uses (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id    UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
    visitor_id UUID REFERENCES visitors(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX discount_uses_once ON discount_uses (item_id, visitor_id) WHERE visitor_id IS NOT NULL;
CREATE INDEX discount_uses_item ON discount_uses (item_id);
