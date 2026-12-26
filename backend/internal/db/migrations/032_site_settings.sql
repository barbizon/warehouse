-- Small site-wide settings the main admin changes, one value per key.
CREATE TABLE site_settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
-- Days without a new item or sale after which the dashboard marks a warehouse inactive.
INSERT INTO site_settings (key, value) VALUES ('quiet_days', '30');
