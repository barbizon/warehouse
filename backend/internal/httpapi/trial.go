package httpapi

import (
	"strconv"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// The trial of a warehouse on the free plan; the rule itself is warehouse_blocked in the database.
type trial struct {
	WarehouseID string `json:"warehouse_id"`
	Ends        string `json:"ends"`
	Unblocked   bool   `json:"unblocked"`
	Blocked     bool   `json:"blocked"`
}

const trialCols = `w.id::text, to_char(w.trial_ends, 'YYYY-MM-DD'), w.trial_unblocked, warehouse_blocked(w)`

// GET /platform/trials: every warehouse that is on trial.
func (s *Server) listTrials(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[trial], `SELECT `+trialCols+` FROM warehouses w WHERE w.trial_ends IS NOT NULL`)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// PUT /platform/warehouses/:id/trial {"ends": "2027-01-31", "unblocked": false}
func (s *Server) setTrial(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "warehouse not found")
	}
	var in struct {
		Ends      string `json:"ends"`
		Unblocked bool   `json:"unblocked"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if _, err := time.Parse("2006-01-02", in.Ends); err != nil {
		return badRequest("choose the date the trial ends")
	}
	out, err := one(c.UserContext(), s, "this warehouse is not on a trial", pgx.RowToStructByPos[trial],
		`UPDATE warehouses w SET trial_ends=$2, trial_unblocked=$3 WHERE w.id=$1 AND w.trial_ends IS NOT NULL RETURNING `+trialCols, id, in.Ends, in.Unblocked)
	if err != nil {
		return err
	}
	// Giving more time answers an owner's waiting request for it.
	if !out.Blocked {
		if err := s.closeQuotaRequest(c.UserContext(), id); err != nil {
			return err
		}
	}
	return c.JSON(out)
}

// GET /platform/trial: how long a new trial lasts.
func (s *Server) getTrialDays(c *fiber.Ctx) error {
	var days int
	if err := s.db.QueryRow(c.UserContext(), `SELECT value::int FROM site_settings WHERE key='trial_days'`).Scan(&days); err != nil {
		return err
	}
	return c.JSON(fiber.Map{"days": days})
}

// PUT /platform/trial {"days": 30}. Trials already running keep their date.
func (s *Server) setTrialDays(c *fiber.Ctx) error {
	var in struct {
		Days int `json:"days"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if in.Days < 1 || in.Days > 3650 {
		return badRequest("the trial must be from 1 to 3650 days")
	}
	if _, err := s.db.Exec(c.UserContext(), `UPDATE site_settings SET value=$1 WHERE key='trial_days'`, strconv.Itoa(in.Days)); err != nil {
		return err
	}
	return c.JSON(fiber.Map{"days": in.Days})
}
