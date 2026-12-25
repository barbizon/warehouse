package httpapi

import (
	"context"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// Kinds of push notification the main admin can switch off site-wide (the device test is always allowed).
var notifyKinds = []string{"new_sale", "new_item", "new_request", "item_question", "request_reply", "warehouse_request", "warehouse_approved"}

// notifyOn: whether this kind is allowed. A kind with no setting is on; a failed lookup also lets it through.
func (s *Server) notifyOn(ctx context.Context, kind string) bool {
	var on bool
	if err := s.db.QueryRow(ctx, `SELECT enabled FROM notification_settings WHERE kind=$1`, kind).Scan(&on); err != nil {
		return true
	}
	return on
}

type notifySetting struct {
	Kind    string `json:"kind"`
	Enabled bool   `json:"enabled"`
}

func (s *Server) listNotifySettings(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[notifySetting], `SELECT k.kind, COALESCE(n.enabled, true)
		FROM unnest($1::text[]) WITH ORDINALITY AS k(kind, pos) LEFT JOIN notification_settings n ON n.kind=k.kind ORDER BY k.pos`, notifyKinds)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

func (s *Server) setNotifySetting(c *fiber.Ctx) error {
	kind := c.Params("kind")
	known := false
	for i := range notifyKinds {
		known = known || notifyKinds[i] == kind
	}
	if !known {
		return fiber.NewError(404, "unknown notification")
	}
	var in struct {
		Enabled *bool `json:"enabled"`
	}
	if err := c.BodyParser(&in); err != nil || in.Enabled == nil {
		return fiber.NewError(400, "enabled is required")
	}
	if _, err := s.db.Exec(c.UserContext(), `INSERT INTO notification_settings(kind, enabled) VALUES($1,$2)
		ON CONFLICT (kind) DO UPDATE SET enabled=EXCLUDED.enabled, updated_at=now()`, kind, *in.Enabled); err != nil {
		return err
	}
	return c.JSON(notifySetting{Kind: kind, Enabled: *in.Enabled})
}

// notifyNewItem pushes a new available item to visitors who follow its warehouse (RSVP'd to a sale or asked it something).
func (s *Server) notifyNewItem(ctx context.Context, it Item) {
	if it.Status != "available" || !s.notifyOn(ctx, "new_item") {
		return
	}
	ids, err := s.warehouseFollowers(ctx, it.WarehouseID)
	if err == nil {
		err = s.enqueue(ctx, ids, pushPayload{URL: "/#/item/" + it.ID, Text: map[string]pushText{
			"en": {Title: it.WarehouseName + ": new item", Body: it.Name},
			"he": {Title: it.WarehouseName + ": פריט חדש", Body: it.Name},
		}})
	}
	if err != nil {
		logf("push: queue new item %s: %v", it.ID, err)
	}
}

// warehouseFollowers: visitors with a device subscribed who RSVP'd to one of the warehouse's sales or asked it something.
func (s *Server) warehouseFollowers(ctx context.Context, warehouseID string) ([]string, error) {
	return many(ctx, s, pgx.RowTo[string], `SELECT DISTINCT p.visitor_id::text FROM push_subscriptions p WHERE p.visitor_id IN (
		SELECT a.visitor_id FROM attendance a JOIN opening_events e ON e.id=a.event_id WHERE e.warehouse_id=$1
		UNION SELECT visitor_id FROM item_requests WHERE warehouse_id=$1)`, warehouseID)
}
