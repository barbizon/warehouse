-- Categories become one managed list: each row is a category items are posted into,
-- with its own name in both languages, colour and optional page on the site.
ALTER TABLE inventory_items DROP CONSTRAINT IF EXISTS inventory_items_category_check;
DELETE FROM collections;
ALTER TABLE collections DROP COLUMN categories;
ALTER TABLE collections ADD COLUMN name_en TEXT NOT NULL DEFAULT '';
ALTER TABLE collections ADD COLUMN sort INT NOT NULL DEFAULT 0;
INSERT INTO collections (slug, name, name_en, color, active, sort) VALUES
    ('furniture', 'רהיטים',       'Furniture', '#8a5a2b', true, 1),
    ('tableware', 'כלי שולחן',    'Tableware', '#5b7f3a', true, 2),
    ('kitchen',   'מטבח',         'Kitchen',   '#b5462f', true, 3),
    ('lighting',  'תאורה',        'Lighting',  '#b07d12', true, 4),
    ('decor',     'קישוט ועיצוב', 'Decor',     '#2a6f97', true, 5),
    ('textiles',  'טקסטיל',       'Textiles',  '#7b4f9d', true, 6);
