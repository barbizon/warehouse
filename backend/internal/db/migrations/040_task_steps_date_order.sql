-- Dated steps are listed in date order. They trade places among themselves; undated steps stay put.
WITH dated AS (SELECT id, plan_id, position, created_at, COALESCE(starts_at, ends_at) AS starts, ends_at
        FROM task_steps WHERE COALESCE(starts_at, ends_at) IS NOT NULL),
    places AS (SELECT plan_id, position, row_number() OVER (PARTITION BY plan_id ORDER BY position, created_at) n FROM dated),
    ordered AS (SELECT id, plan_id, row_number() OVER (PARTITION BY plan_id ORDER BY starts, ends_at, position) n FROM dated)
UPDATE task_steps SET position = places.position FROM ordered JOIN places USING (plan_id, n) WHERE task_steps.id = ordered.id;
