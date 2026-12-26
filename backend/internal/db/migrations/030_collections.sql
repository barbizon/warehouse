-- Subsites: the main admin groups item categories under a name, a link and a colour.
CREATE TABLE collections (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug       TEXT NOT NULL UNIQUE,
    name       TEXT NOT NULL,
    tagline    TEXT NOT NULL DEFAULT '',
    categories TEXT[] NOT NULL,
    color      TEXT NOT NULL,
    active     BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
