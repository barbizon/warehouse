package httpapi

import (
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// promotedLast gives ORDER BY terms that put targets promoted right now first. Several promoted at once
// take turns: their order is reshuffled every 10 minutes (stable in between, so paging stays consistent).
func promotedLast(kind, idExpr string) string {
	live := `EXISTS (SELECT 1 FROM promotions p WHERE p.kind='` + kind + `' AND p.target_id=` + idExpr +
		` AND p.starts_at <= now() AND p.ends_at > now())`
	return `NOT ` + live + `, CASE WHEN ` + live + ` THEN md5(` + idExpr + `::text || floor(extract(epoch FROM now()) / 600)::text) END`
}

type Promotion struct {
	ID            string    `json:"id"`
	Kind          string    `json:"kind"`
	TargetID      string    `json:"target_id"`
	TargetName    string    `json:"target_name"`
	WarehouseName string    `json:"warehouse_name"`
	StartsAt      time.Time `json:"starts_at"`
	EndsAt        time.Time `json:"ends_at"`
}

// Promotions whose target still exists, with its name and warehouse.
const promotionSelect = `SELECT p.id::text, p.kind, p.target_id::text,
	COALESCE(w.name, e.title, i.name), COALESCE(w.name, ew.name, iw.name), p.starts_at, p.ends_at
	FROM promotions p
	LEFT JOIN warehouses w ON p.kind='warehouse' AND w.id=p.target_id
	LEFT JOIN opening_events e ON p.kind='sale' AND e.id=p.target_id
	LEFT JOIN warehouses ew ON ew.id=e.warehouse_id
	LEFT JOIN inventory_items i ON p.kind='item' AND i.id=p.target_id
	LEFT JOIN warehouses iw ON iw.id=i.warehouse_id
	WHERE COALESCE(w.id, e.id, i.id) IS NOT NULL `

// GET /platform/promotions: current and future first, then past.
func (s *Server) listPromotions(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Promotion],
		promotionSelect+`ORDER BY (p.ends_at <= now()), p.starts_at`)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

type promotionInput struct {
	Kind     string `json:"kind"`
	TargetID string `json:"target_id"`
	StartsAt string `json:"starts_at"`
	EndsAt   string `json:"ends_at"`
}

func (s *Server) parsePromotion(c *fiber.Ctx) (promotionInput, *time.Time, *time.Time, error) {
	var in promotionInput
	if err := parseBody(c, &in); err != nil {
		return in, nil, nil, err
	}
	if err := oneOf("kind", in.Kind, "warehouse", "sale", "item"); err != nil {
		return in, nil, nil, err
	}
	if !isUUID(in.TargetID) {
		return in, nil, nil, badRequest("target_id is required")
	}
	starts, err := parseTime("starts_at", in.StartsAt, true)
	if err != nil {
		return in, nil, nil, err
	}
	ends, err := parseTime("ends_at", in.EndsAt, true)
	if err != nil {
		return in, nil, nil, err
	}
	if !ends.After(*starts) {
		return in, nil, nil, badRequest("the end must be after the start")
	}
	table := map[string]string{"warehouse": "warehouses", "sale": "opening_events", "item": "inventory_items"}[in.Kind]
	var exists bool
	if err := s.db.QueryRow(c.UserContext(), `SELECT EXISTS (SELECT 1 FROM `+table+` WHERE id=$1)`, in.TargetID).Scan(&exists); err != nil {
		return in, nil, nil, err
	}
	if !exists {
		return in, nil, nil, fiber.NewError(404, "not found")
	}
	return in, starts, ends, nil
}

func (s *Server) promotionByID(c *fiber.Ctx, id string) (Promotion, error) {
	return one(c.UserContext(), s, "promotion not found", pgx.RowToStructByPos[Promotion], promotionSelect+`AND p.id=$1`, id)
}

// POST /platform/promotions
func (s *Server) createPromotion(c *fiber.Ctx) error {
	in, starts, ends, err := s.parsePromotion(c)
	if err != nil {
		return err
	}
	var id string
	if err := s.db.QueryRow(c.UserContext(), `INSERT INTO promotions (kind, target_id, starts_at, ends_at) VALUES ($1, $2, $3, $4) RETURNING id::text`,
		in.Kind, in.TargetID, starts, ends).Scan(&id); err != nil {
		return err
	}
	p, err := s.promotionByID(c, id)
	if err != nil {
		return err
	}
	return c.Status(201).JSON(p)
}

// PUT /platform/promotions/:id changes the dates.
func (s *Server) updatePromotion(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "promotion not found")
	}
	in, starts, ends, err := s.parsePromotion(c)
	if err != nil {
		return err
	}
	tag, err := s.db.Exec(c.UserContext(), `UPDATE promotions SET kind=$2, target_id=$3, starts_at=$4, ends_at=$5 WHERE id=$1`, id, in.Kind, in.TargetID, starts, ends)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(404, "promotion not found")
	}
	p, err := s.promotionByID(c, id)
	if err != nil {
		return err
	}
	return c.JSON(p)
}

// DELETE /platform/promotions/:id
func (s *Server) deletePromotion(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "promotion not found")
	}
	if _, err := s.db.Exec(c.UserContext(), `DELETE FROM promotions WHERE id=$1`, id); err != nil {
		return err
	}
	return c.SendStatus(204)
}
