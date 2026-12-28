package httpapi

import (
	"strconv"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// DashboardRow is one warehouse on the main admin's dashboard: what it posted and when it last did.
type DashboardRow struct {
	ID             string     `json:"id"`
	Slug           string     `json:"slug"`
	Name           string     `json:"name"`
	LogoURL        string     `json:"logo_url"`
	Active         bool       `json:"active"`
	Plan           string     `json:"plan"`
	ItemsAvailable int        `json:"items_available"`
	ItemsSold      int        `json:"items_sold"`
	Sales          int        `json:"sales"`
	OpenRequests   int        `json:"open_requests"`
	LastPostAt     *time.Time `json:"last_post_at"`
	CreatedAt      time.Time  `json:"created_at"`
}

// Dashboard is the warehouses plus the number of quiet days after which one counts as inactive.
type Dashboard struct {
	QuietDays  int            `json:"quiet_days"`
	Warehouses []DashboardRow `json:"warehouses"`
}

// GET /platform/dashboard: every warehouse, most recently posting first.
func (s *Server) platformDashboard(c *fiber.Ctx) error {
	var out Dashboard
	if err := s.db.QueryRow(c.UserContext(), `SELECT value::int FROM site_settings WHERE key='quiet_days'`).Scan(&out.QuietDays); err != nil {
		return err
	}
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[DashboardRow], `SELECT w.id::text, w.slug, w.name, w.logo_url, w.active, COALESCE(w.plan, ''),
		(SELECT count(*)::int FROM inventory_items i WHERE i.warehouse_id=w.id AND i.status='available'),
		(SELECT count(*)::int FROM inventory_items i WHERE i.warehouse_id=w.id AND i.status='sold'),
		(SELECT count(*)::int FROM opening_events e WHERE e.warehouse_id=w.id AND e.status='published'),
		(SELECT count(*)::int FROM item_requests r WHERE r.warehouse_id=w.id AND r.status='pending'),
		GREATEST((SELECT max(i.created_at) FROM inventory_items i WHERE i.warehouse_id=w.id),
		         (SELECT max(e.created_at) FROM opening_events e WHERE e.warehouse_id=w.id)) AS last_post,
		w.created_at
		FROM warehouses w WHERE w.seller_id IS NULL ORDER BY last_post DESC NULLS LAST, w.name`)
	if err != nil {
		return err
	}
	out.Warehouses = list
	return c.JSON(out)
}

// PUT /platform/dashboard/quiet-days {"days": n}
func (s *Server) setQuietDays(c *fiber.Ctx) error {
	var in struct {
		Days int `json:"days"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if in.Days < 1 || in.Days > 365 {
		return badRequest("days must be 1-365")
	}
	if _, err := s.db.Exec(c.UserContext(), `UPDATE site_settings SET value=$1 WHERE key='quiet_days'`, strconv.Itoa(in.Days)); err != nil {
		return err
	}
	return c.JSON(fiber.Map{"quiet_days": in.Days})
}
