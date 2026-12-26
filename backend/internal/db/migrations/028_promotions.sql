-- The main admin promotes a warehouse, sale or item to the front of the lists for a time window.
CREATE TABLE promotions (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind       TEXT NOT NULL CHECK (kind IN ('warehouse', 'sale', 'item')),
    target_id  UUID NOT NULL,
    starts_at  TIMESTAMPTZ NOT NULL,
    ends_at    TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX promotions_target ON promotions (kind, target_id);
