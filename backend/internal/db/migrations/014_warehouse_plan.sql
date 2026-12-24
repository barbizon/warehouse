-- Plan a warehouse is on (draft for future billing; not enforced yet). NULL = no plan chosen.
ALTER TABLE warehouses ADD COLUMN plan TEXT CHECK (plan IN ('free', 'basic', 'pro'));
