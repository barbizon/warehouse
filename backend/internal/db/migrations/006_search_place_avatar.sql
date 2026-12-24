-- Where a sale takes place, and profile photos.
ALTER TABLE opening_events ADD COLUMN address TEXT NOT NULL DEFAULT '';
ALTER TABLE opening_events ADD COLUMN lat DOUBLE PRECISION CHECK (lat BETWEEN -90 AND 90);
ALTER TABLE opening_events ADD COLUMN lng DOUBLE PRECISION CHECK (lng BETWEEN -180 AND 180);
ALTER TABLE opening_events ADD CONSTRAINT event_point_whole CHECK ((lat IS NULL) = (lng IS NULL));
ALTER TABLE visitors ADD COLUMN avatar_url TEXT NOT NULL DEFAULT '';
ALTER TABLE staff_accounts ADD COLUMN avatar_url TEXT NOT NULL DEFAULT '';
