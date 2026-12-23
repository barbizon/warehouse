-- Item categories become a fixed list; the site shows them translated.
UPDATE inventory_items SET category = CASE
    WHEN lower(category) IN ('furniture', 'chairs', 'tables', 'רהיטים') THEN 'furniture'
    WHEN lower(category) IN ('tableware', 'plates', 'cups', 'dishes', 'glasses', 'כלי שולחן', 'צלחות', 'כוסות') THEN 'tableware'
    WHEN lower(category) IN ('kitchen', 'kitchenware', 'מטבח') THEN 'kitchen'
    WHEN lower(category) IN ('lighting', 'lamps', 'lights', 'תאורה', 'מנורות') THEN 'lighting'
    WHEN lower(category) IN ('decor', 'decoration', 'decorations', 'קישוטים', 'עיצוב') THEN 'decor'
    WHEN lower(category) IN ('textiles', 'textile', 'linen', 'rugs', 'טקסטיל') THEN 'textiles'
    ELSE 'unspecified'
END;
ALTER TABLE inventory_items ADD CONSTRAINT inventory_items_category_check
    CHECK (category IN ('furniture', 'tableware', 'kitchen', 'lighting', 'decor', 'textiles', 'unspecified'));
