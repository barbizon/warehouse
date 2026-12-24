-- General requests belong to no warehouse; every warehouse may answer once; staff get push notifications.
ALTER TABLE warehouses ADD COLUMN notify_requests BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE staff_accounts ADD COLUMN requests_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE item_requests ALTER COLUMN warehouse_id DROP NOT NULL;
ALTER TABLE request_replies ADD COLUMN warehouse_id UUID REFERENCES warehouses(id) ON DELETE CASCADE;
UPDATE request_replies rr SET warehouse_id = r.warehouse_id FROM item_requests r WHERE r.id = rr.request_id;
DELETE FROM request_replies WHERE warehouse_id IS NULL;
ALTER TABLE request_replies ALTER COLUMN warehouse_id SET NOT NULL;
ALTER TABLE request_replies DROP CONSTRAINT request_replies_pkey;
ALTER TABLE request_replies ADD PRIMARY KEY (request_id, warehouse_id);
-- Requests that were not about an item become general requests; their replies keep their warehouse.
UPDATE item_requests SET warehouse_id = NULL WHERE item_id IS NULL;
CREATE INDEX idx_requests_general ON item_requests (created_at DESC) WHERE warehouse_id IS NULL;

ALTER TABLE push_subscriptions ALTER COLUMN visitor_id DROP NOT NULL;
ALTER TABLE push_subscriptions ADD COLUMN staff_id UUID REFERENCES staff_accounts(id) ON DELETE CASCADE;
ALTER TABLE push_subscriptions ADD CONSTRAINT push_one_owner CHECK ((visitor_id IS NULL) <> (staff_id IS NULL));
CREATE INDEX idx_push_staff ON push_subscriptions (staff_id);

ALTER TABLE notification_jobs ALTER COLUMN visitor_id DROP NOT NULL;
ALTER TABLE notification_jobs ADD COLUMN staff_id UUID REFERENCES staff_accounts(id) ON DELETE CASCADE;
ALTER TABLE notification_jobs ADD CONSTRAINT job_one_owner CHECK ((visitor_id IS NULL) <> (staff_id IS NULL));
