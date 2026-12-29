package httpapi

import (
	"errors"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// Tasks: plans made of steps, each step with a dated history. The main admin always has them;
// an owner only once the main admin opens them for the warehouse.

var taskStatuses = []string{"todo", "doing", "paused", "done"}

type taskPlan struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	TargetDate *string `json:"target_date"`
	EventID    *string `json:"event_id"`
	Total      int     `json:"total"`
	Done       int     `json:"done"`
	NextStep   string  `json:"next_step"`
}

type taskStep struct {
	ID       string       `json:"id"`
	Title    string       `json:"title"`
	Details  string       `json:"details"`
	StartsAt *time.Time   `json:"starts_at"`
	EndsAt   *time.Time   `json:"ends_at"`
	Status   string       `json:"status"`
	Updates  []taskUpdate `json:"updates" db:"-"`
}

type taskUpdate struct {
	ID        string    `json:"id"`
	StepID    string    `json:"step_id"`
	Note      string    `json:"note"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"created_at"`
}

const taskPlanSelect = `SELECT p.id::text, p.name, p.target_date::text, p.event_id::text,
	(SELECT count(*)::int FROM task_steps s WHERE s.plan_id=p.id),
	(SELECT count(*)::int FROM task_steps s WHERE s.plan_id=p.id AND s.status='done'),
	COALESCE((SELECT s.title FROM task_steps s WHERE s.plan_id=p.id AND s.status IN ('todo','doing') ORDER BY s.position LIMIT 1), '')
	FROM task_plans p `

func (s *Server) tasksAllowed(c *fiber.Ctx) error {
	if currentStaff(c).Role != "superadmin" {
		var allowed bool
		if err := s.db.QueryRow(c.UserContext(), `SELECT allow_tasks FROM warehouses WHERE id=$1`, scopedWarehouse(c)).Scan(&allowed); err != nil {
			return err
		}
		if !allowed {
			return fiber.NewError(403, "tasks are not open for this warehouse")
		}
	}
	return c.Next()
}

func (s *Server) setWarehouseTasks(c *fiber.Ctx) error {
	var in struct {
		Allow bool `json:"allow_tasks"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "warehouse not found")
	}
	w, err := one(c.UserContext(), s, "warehouse not found", pgx.RowToStructByPos[Warehouse],
		`UPDATE warehouses SET allow_tasks=$2 WHERE id=$1 RETURNING `+warehouseCols, id, in.Allow)
	if err != nil {
		return err
	}
	return c.JSON(w)
}

// taskText trims a field and refuses one that is too long.
func taskText(v string, max int) (string, error) {
	v = strings.TrimSpace(v)
	if utf8.RuneCountInString(v) > max {
		return "", badRequest("the text is too long")
	}
	return v, nil
}

// taskDate turns "" into no date.
func taskDate(v string) (*string, error) {
	if v == "" {
		return nil, nil
	}
	if _, err := time.Parse("2006-01-02", v); err != nil {
		return nil, badRequest("enter a valid date")
	}
	return &v, nil
}

// planID returns the address's plan after checking it belongs to the scoped warehouse.
func (s *Server) planID(c *fiber.Ctx) (string, error) {
	id := c.Params("plan")
	var found bool
	if isUUID(id) {
		if err := s.db.QueryRow(c.UserContext(), `SELECT EXISTS(SELECT 1 FROM task_plans WHERE id=$1 AND warehouse_id=$2)`,
			id, scopedWarehouse(c)).Scan(&found); err != nil {
			return "", err
		}
	}
	if !found {
		return "", fiber.NewError(404, "plan not found")
	}
	return id, nil
}

// stepID does the same for a step of that plan.
func (s *Server) stepID(c *fiber.Ctx) (string, error) {
	plan, err := s.planID(c)
	if err != nil {
		return "", err
	}
	id := c.Params("step")
	var found bool
	if isUUID(id) {
		if err := s.db.QueryRow(c.UserContext(), `SELECT EXISTS(SELECT 1 FROM task_steps WHERE id=$1 AND plan_id=$2)`, id, plan).Scan(&found); err != nil {
			return "", err
		}
	}
	if !found {
		return "", fiber.NewError(404, "step not found")
	}
	return id, nil
}

func (s *Server) taskPlans(c *fiber.Ctx) error {
	rows, err := s.db.Query(c.UserContext(), taskPlanSelect+`WHERE p.warehouse_id=$1 ORDER BY p.created_at DESC`, scopedWarehouse(c))
	if err != nil {
		return err
	}
	plans, err := pgx.CollectRows(rows, pgx.RowToStructByPos[taskPlan])
	if err != nil {
		return err
	}
	return c.JSON(plans)
}

type taskPlanInput struct {
	Name       string `json:"name"`
	TargetDate string `json:"target_date"`
	EventID    string `json:"event_id"`
	// Steps are the titles a new plan starts with, from a template in the admin's language.
	Steps []string `json:"steps"`
}

func (s *Server) readTaskPlan(c *fiber.Ctx) (in taskPlanInput, date, event *string, err error) {
	if err = parseBody(c, &in); err != nil {
		return
	}
	if in.Name, err = taskText(in.Name, 120); err != nil {
		return
	}
	if in.Name == "" {
		err = badRequest("enter a name")
		return
	}
	if date, err = taskDate(in.TargetDate); err != nil {
		return
	}
	if in.EventID != "" {
		var found bool
		if isUUID(in.EventID) {
			if err = s.db.QueryRow(c.UserContext(), `SELECT EXISTS(SELECT 1 FROM opening_events WHERE id=$1 AND warehouse_id=$2)`,
				in.EventID, scopedWarehouse(c)).Scan(&found); err != nil {
				return
			}
		}
		if !found {
			err = fiber.NewError(404, "sale not found")
			return
		}
		event = &in.EventID
	}
	return
}

func (s *Server) createTaskPlan(c *fiber.Ctx) error {
	in, date, event, err := s.readTaskPlan(c)
	if err != nil {
		return err
	}
	if len(in.Steps) > 30 {
		return badRequest("the text is too long")
	}
	ctx := c.UserContext()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var id string
	if err = tx.QueryRow(ctx, `INSERT INTO task_plans (warehouse_id, name, target_date, event_id) VALUES ($1,$2,$3,$4) RETURNING id::text`,
		scopedWarehouse(c), in.Name, date, event).Scan(&id); err != nil {
		return err
	}
	for i, title := range in.Steps {
		if title, err = taskText(title, 120); err != nil {
			return err
		}
		if title == "" {
			continue
		}
		if _, err = tx.Exec(ctx, `INSERT INTO task_steps (plan_id, position, title) VALUES ($1,$2,$3)`, id, i, title); err != nil {
			return err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return c.Status(201).JSON(fiber.Map{"id": id})
}

func (s *Server) getTaskPlan(c *fiber.Ctx) error {
	id, err := s.planID(c)
	if err != nil {
		return err
	}
	ctx := c.UserContext()
	plan, err := one(ctx, s, "plan not found", pgx.RowToStructByPos[taskPlan], taskPlanSelect+`WHERE p.id=$1`, id)
	if err != nil {
		return err
	}
	rows, err := s.db.Query(ctx, `SELECT id::text, title, details, starts_at, ends_at, status FROM task_steps WHERE plan_id=$1 ORDER BY position, created_at`, id)
	if err != nil {
		return err
	}
	steps, err := pgx.CollectRows(rows, pgx.RowToStructByName[taskStep])
	if err != nil {
		return err
	}
	rows, err = s.db.Query(ctx, `SELECT u.id::text, u.step_id::text, u.note, u.status, u.created_at
		FROM task_updates u JOIN task_steps s ON s.id=u.step_id WHERE s.plan_id=$1 ORDER BY u.created_at DESC`, id)
	if err != nil {
		return err
	}
	updates, err := pgx.CollectRows(rows, pgx.RowToStructByPos[taskUpdate])
	if err != nil {
		return err
	}
	for i := range steps {
		steps[i].Updates = []taskUpdate{}
		for _, u := range updates {
			if u.StepID == steps[i].ID {
				steps[i].Updates = append(steps[i].Updates, u)
			}
		}
	}
	return c.JSON(fiber.Map{"plan": plan, "steps": steps})
}

func (s *Server) updateTaskPlan(c *fiber.Ctx) error {
	id, err := s.planID(c)
	if err != nil {
		return err
	}
	in, date, event, err := s.readTaskPlan(c)
	if err != nil {
		return err
	}
	if _, err = s.db.Exec(c.UserContext(), `UPDATE task_plans SET name=$2, target_date=$3, event_id=$4 WHERE id=$1`, id, in.Name, date, event); err != nil {
		return err
	}
	return c.SendStatus(204)
}

func (s *Server) deleteTaskPlan(c *fiber.Ctx) error {
	id, err := s.planID(c)
	if err != nil {
		return err
	}
	if _, err = s.db.Exec(c.UserContext(), `DELETE FROM task_plans WHERE id=$1`, id); err != nil {
		return err
	}
	return c.SendStatus(204)
}

// orderTaskSteps numbers the plan's steps in the order given. Ids of other plans are left alone.
// The times then go back in date order down the list: a moved step takes the times of its new place.
// Steps without a time stay without one.
func (s *Server) orderTaskSteps(c *fiber.Ctx) error {
	plan, err := s.planID(c)
	if err != nil {
		return err
	}
	var in struct {
		IDs []string `json:"ids"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	ctx := c.UserContext()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `UPDATE task_steps SET position=o.n
		FROM unnest($2::text[]) WITH ORDINALITY o(id, n) WHERE task_steps.id::text=o.id AND task_steps.plan_id=$1`, plan, in.IDs); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `WITH timed AS (SELECT id, position, created_at, starts_at, ends_at FROM task_steps
			WHERE plan_id=$1 AND COALESCE(starts_at, ends_at) IS NOT NULL),
		times AS (SELECT starts_at, ends_at, row_number() OVER (ORDER BY COALESCE(starts_at, ends_at), ends_at) n FROM timed),
		places AS (SELECT id, row_number() OVER (ORDER BY position, created_at) n FROM timed)
		UPDATE task_steps SET starts_at=times.starts_at, ends_at=times.ends_at
		FROM places JOIN times USING (n) WHERE task_steps.id=places.id`, plan); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return c.SendStatus(204)
}

type taskStepInput struct {
	Title    string     `json:"title"`
	Details  string     `json:"details"`
	StartsAt *time.Time `json:"starts_at"`
	EndsAt   *time.Time `json:"ends_at"`
	Status   string     `json:"status"`
}

func readTaskStep(c *fiber.Ctx) (in taskStepInput, err error) {
	if err = parseBody(c, &in); err != nil {
		return
	}
	if in.Title, err = taskText(in.Title, 120); err != nil {
		return
	}
	if in.Title == "" {
		err = badRequest("enter a name")
		return
	}
	if in.Details, err = taskText(in.Details, 4000); err != nil {
		return
	}
	if in.Status == "" {
		in.Status = "todo"
	}
	if !slices.Contains(taskStatuses, in.Status) {
		err = badRequest("unknown status")
		return
	}
	if in.StartsAt != nil && in.EndsAt != nil && in.EndsAt.Before(*in.StartsAt) {
		err = badRequest("the end is before the start")
	}
	return
}

// sortDatedSteps puts the dated steps in date order. They trade places among themselves; undated steps stay put.
func (s *Server) sortDatedSteps(c *fiber.Ctx, plan string) error {
	_, err := s.db.Exec(c.UserContext(), `WITH dated AS (SELECT id, position, created_at, COALESCE(starts_at, ends_at) AS starts, ends_at
			FROM task_steps WHERE plan_id=$1 AND COALESCE(starts_at, ends_at) IS NOT NULL),
		places AS (SELECT position, row_number() OVER (ORDER BY position, created_at) n FROM dated),
		ordered AS (SELECT id, row_number() OVER (ORDER BY starts, ends_at, position) n FROM dated)
		UPDATE task_steps SET position=places.position FROM ordered JOIN places USING (n) WHERE task_steps.id=ordered.id`, plan)
	return err
}

func (s *Server) createTaskStep(c *fiber.Ctx) error {
	plan, err := s.planID(c)
	if err != nil {
		return err
	}
	in, err := readTaskStep(c)
	if err != nil {
		return err
	}
	if _, err = s.db.Exec(c.UserContext(), `INSERT INTO task_steps (plan_id, position, title, details, starts_at, ends_at, status)
		SELECT $1, COALESCE(max(position)+1, 0), $2, $3, $4, $5, $6 FROM task_steps WHERE plan_id=$1`,
		plan, in.Title, in.Details, in.StartsAt, in.EndsAt, in.Status); err != nil {
		return err
	}
	if err = s.sortDatedSteps(c, plan); err != nil {
		return err
	}
	return c.SendStatus(201)
}

func (s *Server) updateTaskStep(c *fiber.Ctx) error {
	id, err := s.stepID(c)
	if err != nil {
		return err
	}
	in, err := readTaskStep(c)
	if err != nil {
		return err
	}
	// A new status goes into the history. "before" reads the row as it was.
	if _, err = s.db.Exec(c.UserContext(), `WITH before AS (SELECT status FROM task_steps WHERE id=$1),
		changed AS (UPDATE task_steps SET title=$2, details=$3, starts_at=$4, ends_at=$5, status=$6 WHERE id=$1)
		INSERT INTO task_updates (step_id, status) SELECT $1, $6 FROM before WHERE status<>$6`,
		id, in.Title, in.Details, in.StartsAt, in.EndsAt, in.Status); err != nil {
		return err
	}
	if err = s.sortDatedSteps(c, c.Params("plan")); err != nil {
		return err
	}
	return c.SendStatus(204)
}

func (s *Server) deleteTaskStep(c *fiber.Ctx) error {
	id, err := s.stepID(c)
	if err != nil {
		return err
	}
	if _, err = s.db.Exec(c.UserContext(), `DELETE FROM task_steps WHERE id=$1`, id); err != nil {
		return err
	}
	return c.SendStatus(204)
}

// saveTaskNote adds a note to a step's history, or rewrites one when the address names it.
func (s *Server) saveTaskNote(c *fiber.Ctx) error {
	step, err := s.stepID(c)
	if err != nil {
		return err
	}
	// At is when it happened; left out, a new note is now and an edited one keeps its date.
	var in struct {
		Note string     `json:"note"`
		At   *time.Time `json:"at"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	note, err := taskText(in.Note, 4000)
	if err != nil {
		return err
	}
	if note == "" {
		return badRequest("write a note")
	}
	ctx := c.UserContext()
	if id := c.Params("update"); id != "" {
		var found string
		err = pgx.ErrNoRows
		if isUUID(id) {
			err = s.db.QueryRow(ctx, `UPDATE task_updates SET note=$3, created_at=COALESCE($4, created_at) WHERE id=$1 AND step_id=$2 AND status='' RETURNING id::text`, id, step, note, in.At).Scan(&found)
		}
		if errors.Is(err, pgx.ErrNoRows) {
			return fiber.NewError(404, "note not found")
		}
		if err != nil {
			return err
		}
		return c.SendStatus(204)
	}
	if _, err = s.db.Exec(ctx, `INSERT INTO task_updates (step_id, note, created_at) VALUES ($1,$2,COALESCE($3, now()))`, step, note, in.At); err != nil {
		return err
	}
	return c.SendStatus(201)
}
