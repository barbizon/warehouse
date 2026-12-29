-- Tasks: a warehouse's plans, their steps and each step's history. Opened per warehouse by the main admin.
ALTER TABLE warehouses ADD COLUMN allow_tasks BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE task_plans (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    target_date  DATE,
    event_id     UUID REFERENCES opening_events(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_task_plans_warehouse ON task_plans (warehouse_id, created_at DESC);

CREATE TABLE task_steps (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_id    UUID NOT NULL REFERENCES task_plans(id) ON DELETE CASCADE,
    position   INT NOT NULL,
    title      TEXT NOT NULL,
    details    TEXT NOT NULL DEFAULT '',
    due_date   DATE,
    status     TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_task_steps_plan ON task_steps (plan_id, position);

-- A note, or a change of status (status set, note empty).
CREATE TABLE task_updates (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    step_id    UUID NOT NULL REFERENCES task_steps(id) ON DELETE CASCADE,
    note       TEXT NOT NULL DEFAULT '',
    status     TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_task_updates_step ON task_updates (step_id, created_at);
