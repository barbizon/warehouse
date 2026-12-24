-- A garage sale shows many things, so it gets a photo list like an item; image_url stays as the cover (first photo).
ALTER TABLE opening_events ADD COLUMN photo_urls TEXT[] NOT NULL DEFAULT '{}';
UPDATE opening_events SET photo_urls = ARRAY[image_url] WHERE image_url <> '';
