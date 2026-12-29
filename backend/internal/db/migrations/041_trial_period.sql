-- A warehouse on the free plan is on trial: after trial_ends its items and sales are hidden until
-- the main admin moves the date or unblocks it. Sellers without a warehouse have no trial.
ALTER TABLE warehouses ADD COLUMN trial_ends DATE, ADD COLUMN trial_unblocked BOOLEAN NOT NULL DEFAULT false;
INSERT INTO site_settings (key, value) VALUES ('trial_days', '30');

CREATE FUNCTION trial_today() RETURNS date LANGUAGE sql STABLE AS
$$ SELECT (now() AT TIME ZONE 'Asia/Jerusalem')::date $$;

-- Whether the warehouse's trial is over and nothing lifts the block. The last day is still open.
CREATE FUNCTION warehouse_blocked(w warehouses) RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT w.trial_ends IS NOT NULL AND w.trial_ends < trial_today() AND NOT w.trial_unblocked AND NOT w.trusted $$;

-- Whether visitors see the warehouse's content.
CREATE FUNCTION warehouse_open(w warehouses) RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT w.active AND NOT warehouse_blocked(w) $$;

-- Moving onto the free plan starts a trial; moving off it ends the trial.
CREATE FUNCTION set_trial() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.plan = 'free' AND NEW.seller_id IS NULL THEN
        IF (TG_OP = 'INSERT' AND NEW.trial_ends IS NULL) OR (TG_OP = 'UPDATE' AND OLD.plan IS DISTINCT FROM 'free') THEN
            NEW.trial_ends := trial_today() + (SELECT value::int FROM site_settings WHERE key = 'trial_days');
        END IF;
    ELSE
        NEW.trial_ends := NULL;
        NEW.trial_unblocked := false;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER warehouses_trial BEFORE INSERT OR UPDATE OF plan ON warehouses FOR EACH ROW EXECUTE FUNCTION set_trial();

-- Warehouses already on the free plan start their trial today.
UPDATE warehouses SET trial_ends = trial_today() + 30 WHERE plan = 'free' AND seller_id IS NULL;
