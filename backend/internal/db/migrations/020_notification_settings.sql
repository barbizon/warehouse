-- Which kinds of push notification the main admin allows, site-wide. A kind with no row is on.
CREATE TABLE notification_settings (
    kind       TEXT PRIMARY KEY,
    enabled    BOOLEAN NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- New: telling followers about every new item can be a lot, so it starts off.
INSERT INTO notification_settings(kind, enabled) VALUES ('new_item', false);
