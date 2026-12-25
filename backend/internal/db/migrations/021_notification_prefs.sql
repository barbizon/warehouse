-- A person's own choice to stop one kind of notification (no row = they get it, if the site sends it).
CREATE TABLE notification_prefs (
    visitor_id UUID REFERENCES visitors(id) ON DELETE CASCADE,
    staff_id   UUID REFERENCES staff_accounts(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL,
    enabled    BOOLEAN NOT NULL,
    CHECK ((visitor_id IS NULL) <> (staff_id IS NULL))
);
CREATE UNIQUE INDEX notification_prefs_visitor ON notification_prefs(visitor_id, kind) WHERE visitor_id IS NOT NULL;
CREATE UNIQUE INDEX notification_prefs_staff ON notification_prefs(staff_id, kind) WHERE staff_id IS NOT NULL;
