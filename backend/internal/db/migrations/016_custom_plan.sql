-- A warehouse keeps the price and limits of the plan it joined. The main admin can also give it its
-- own price and limits: the plan then reads 'custom'.
ALTER TABLE warehouses ADD COLUMN price INT CHECK (price >= 0);
ALTER TABLE warehouses DROP CONSTRAINT IF EXISTS warehouses_plan_check;
ALTER TABLE warehouses ADD CONSTRAINT warehouses_plan_check CHECK (plan IN ('free', 'basic', 'pro', 'custom'));
UPDATE warehouses w SET price = p.price FROM plans p WHERE p.key = w.plan;
