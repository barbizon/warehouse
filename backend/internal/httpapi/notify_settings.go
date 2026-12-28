package httpapi

import (
	"context"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// Kinds of push notification the main admin can switch off site-wide (the device test is always allowed).
var notifyKinds = []string{"new_sale", "new_item", "new_request", "item_question", "request_reply", "warehouse_request", "warehouse_approved", "plan_request", "plan_request_decided", "item_pending", "item_reviewed"}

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
		err = s.enqueue(ctx, "new_item", ids, pushPayload{URL: "/#/item/" + it.ID, Text: map[string]pushText{
			"en": {Title: it.WarehouseName + ": new item", Body: it.Name},
			"he": {Title: it.WarehouseName + ": פריט חדש", Body: it.Name},
		}})
	}
	if err != nil {
		logf("push: queue new item %s: %v", it.ID, err)
	}
}

// warehouseFollowers: people with a device subscribed who RSVP'd to one of the warehouse's sales or asked it
// something. Owners and admins act as visitors through a linked profile; their device is under their staff account.
func (s *Server) warehouseFollowers(ctx context.Context, warehouseID string) ([]string, error) {
	return many(ctx, s, pgx.RowTo[string], `SELECT v.id::text FROM visitors v WHERE v.id IN (
		SELECT a.visitor_id FROM attendance a JOIN opening_events e ON e.id=a.event_id WHERE e.warehouse_id=$1
		UNION SELECT visitor_id FROM item_requests WHERE warehouse_id=$1)
		AND EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.visitor_id=v.id OR (v.staff_id IS NOT NULL AND p.staff_id=v.staff_id))
		AND NOT EXISTS (SELECT 1 FROM staff_warehouses sw WHERE sw.staff_id=v.staff_id AND sw.warehouse_id=$1)`, warehouseID)
}

// The kinds each role can receive, so each person sees only switches that matter to them. Owners and the main
// admin are also visitors (they follow other warehouses and ask questions), so they get the visitor kinds too.
var kindsByRole = map[string][]string{
	roleVisitor:    {"new_sale", "new_item", "request_reply", "item_reviewed"},
	roleOwner:      {"new_request", "item_question", "plan_request_decided", "new_sale", "new_item", "request_reply"},
	roleSuperadmin: {"warehouse_request", "item_pending", "plan_request", "new_request", "item_question", "new_sale", "new_item", "request_reply"},
}

// kindGroup: which hat a notification belongs to, for grouping the switches.
var kindGroup = map[string]string{
	"new_sale": "visitor", "new_item": "visitor", "request_reply": "visitor",
	"new_request": "owner", "item_question": "owner", "warehouse_request": "admin",
	"plan_request_decided": "owner", "plan_request": "admin",
	"item_pending": "admin", "item_reviewed": "visitor",
}

type myNotifySetting struct {
	Kind        string `json:"kind"`
	Enabled     bool   `json:"enabled"`
	SiteEnabled bool   `json:"site_enabled"`
	Group       string `json:"group"`
}

// myNotifyPrefs: the signed-in person's switches; site_enabled false means the main admin turned that kind off for everyone.
func (s *Server) myNotifyPrefs(c *fiber.Ctx) error {
	vid, sid := pushOwner(c)
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[myNotifySetting], `SELECT k.kind,
		COALESCE((SELECT p.enabled FROM notification_prefs p WHERE p.kind=k.kind AND (p.visitor_id=$2 OR p.staff_id=$3)), true),
		COALESCE((SELECT n.enabled FROM notification_settings n WHERE n.kind=k.kind), true), ''
		FROM unnest($1::text[]) WITH ORDINALITY AS k(kind, pos) ORDER BY k.pos`, kindsByRole[currentClaims(c).Role], vid, sid)
	if err != nil {
		return err
	}
	for i := range list {
		list[i].Group = kindGroup[list[i].Kind]
	}
	return c.JSON(list)
}

func (s *Server) setMyNotifyPref(c *fiber.Ctx) error {
	kind := c.Params("kind")
	known := false
	for _, k := range kindsByRole[currentClaims(c).Role] {
		known = known || k == kind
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
	vid, sid := pushOwner(c)
	q := `INSERT INTO notification_prefs(visitor_id, kind, enabled) VALUES($1,$2,$3)
		ON CONFLICT (visitor_id, kind) WHERE visitor_id IS NOT NULL DO UPDATE SET enabled=EXCLUDED.enabled`
	id := vid
	if sid != nil {
		q = `INSERT INTO notification_prefs(staff_id, kind, enabled) VALUES($1,$2,$3)
		ON CONFLICT (staff_id, kind) WHERE staff_id IS NOT NULL DO UPDATE SET enabled=EXCLUDED.enabled`
		id = sid
	}
	if _, err := s.db.Exec(c.UserContext(), q, *id, kind, *in.Enabled); err != nil {
		return err
	}
	return c.SendStatus(204)
}
