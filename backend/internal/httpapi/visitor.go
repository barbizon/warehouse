package httpapi

import (
	"errors"
	"net/url"
	"strings"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

func (s *Server) rsvp(c *fiber.Ctx) error {
	var in struct {
		Status string `json:"status"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := oneOf("status", in.Status, "coming", "not_coming"); err != nil {
		return err
	}
	id, vid := c.Params("id"), visitorID(c)
	if !isUUID(id) {
		return fiber.NewError(404, "opening not found")
	}
	tag, err := s.db.Exec(c.UserContext(), `INSERT INTO attendance(event_id, visitor_id, status)
		SELECT e.id, $2, $3 FROM opening_events e JOIN warehouses w ON w.id=e.warehouse_id WHERE e.id=$1 AND `+upcomingCondition+`
		ON CONFLICT (event_id, visitor_id) DO UPDATE SET status=EXCLUDED.status, updated_at=now()`, id, *vid, in.Status)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(404, "this opening is not open for replies")
	}
	ev, err := one(c.UserContext(), s, "opening not found", pgx.RowToStructByPos[Event], eventSelect+`WHERE e.id=$2`, vid, id)
	if err != nil {
		return err
	}
	return c.JSON(ev)
}

// clearRSVP withdraws the visitor's answer, so they are counted neither as coming nor as not coming.
func (s *Server) clearRSVP(c *fiber.Ctx) error {
	id, vid := c.Params("id"), visitorID(c)
	if !isUUID(id) {
		return fiber.NewError(404, "opening not found")
	}
	if _, err := s.db.Exec(c.UserContext(), `DELETE FROM attendance WHERE event_id=$1 AND visitor_id=$2`, id, *vid); err != nil {
		return err
	}
	ev, err := one(c.UserContext(), s, "opening not found", pgx.RowToStructByPos[Event], eventSelect+`WHERE e.id=$2`, vid, id)
	if err != nil {
		return err
	}
	return c.JSON(ev)
}

func (s *Server) createRequest(c *fiber.Ctx) error {
	var in struct {
		WarehouseSlug string  `json:"warehouse_slug"`
		ItemID        *string `json:"item_id"`
		Description   string  `json:"description"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	desc, err := requiredText("description", in.Description, 3000)
	if err != nil {
		return err
	}
	var warehouseID string
	err = s.db.QueryRow(c.UserContext(), `SELECT id::text FROM warehouses WHERE slug=$1 AND active`, in.WarehouseSlug).Scan(&warehouseID)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(404, "warehouse not found")
	}
	if err != nil {
		return err
	}
	if in.ItemID != nil && *in.ItemID == "" {
		in.ItemID = nil
	}
	if in.ItemID != nil {
		var ok bool
		if isUUID(*in.ItemID) {
			err = s.db.QueryRow(c.UserContext(), `SELECT EXISTS(SELECT 1 FROM inventory_items WHERE id=$1 AND warehouse_id=$2)`, *in.ItemID, warehouseID).Scan(&ok)
			if err != nil {
				return err
			}
		}
		if !ok {
			return fiber.NewError(400, "the item does not belong to this warehouse")
		}
	}
	var id string
	err = s.db.QueryRow(c.UserContext(), `INSERT INTO item_requests(warehouse_id, visitor_id, item_id, description)
		VALUES($1,$2,$3,$4) RETURNING id::text`, warehouseID, *visitorID(c), in.ItemID, desc).Scan(&id)
	if err != nil {
		return err
	}
	r, err := s.requestByID(c.UserContext(), id, false)
	if err != nil {
		return err
	}
	return c.Status(201).JSON(r)
}

func (s *Server) myRequests(c *fiber.Ctx) error {
	rows, err := s.db.Query(c.UserContext(), requestSelect+`WHERE r.visitor_id=$1 ORDER BY r.created_at DESC`, *visitorID(c))
	if err != nil {
		return err
	}
	list, err := scanRequests(rows, false)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

func (s *Server) subscribePush(c *fiber.Ctx) error {
	var in struct {
		Endpoint string `json:"endpoint"`
		Lang     string `json:"lang"`
		Keys     struct {
			P256dh string `json:"p256dh"`
			Auth   string `json:"auth"`
		} `json:"keys"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	u, err := url.Parse(in.Endpoint)
	if err != nil || u.Scheme != "https" || u.Host == "" || len(in.Endpoint) > 1000 ||
		in.Keys.P256dh == "" || in.Keys.Auth == "" || len(in.Keys.P256dh) > 200 || len(in.Keys.Auth) > 100 {
		return fiber.NewError(400, "invalid push subscription")
	}
	if in.Lang == "" {
		in.Lang = defaultLang
	}
	if err = oneOf("lang", in.Lang, "en", "he"); err != nil {
		return err
	}
	_, err = s.db.Exec(c.UserContext(), `INSERT INTO push_subscriptions(endpoint, visitor_id, p256dh, auth, lang) VALUES($1,$2,$3,$4,$5)
		ON CONFLICT (endpoint) DO UPDATE SET visitor_id=EXCLUDED.visitor_id, p256dh=EXCLUDED.p256dh, auth=EXCLUDED.auth, lang=EXCLUDED.lang`,
		in.Endpoint, *visitorID(c), in.Keys.P256dh, in.Keys.Auth, in.Lang)
	if err != nil {
		return err
	}
	return c.SendStatus(204)
}

func (s *Server) unsubscribePush(c *fiber.Ctx) error {
	var in struct {
		Endpoint string `json:"endpoint"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if _, err := s.db.Exec(c.UserContext(), `DELETE FROM push_subscriptions WHERE endpoint=$1 AND visitor_id=$2`, in.Endpoint, *visitorID(c)); err != nil {
		return err
	}
	return c.SendStatus(204)
}

func (s *Server) testPush(c *fiber.Ctx) error {
	if !s.cfg.PushEnabled() {
		return fiber.NewError(503, "push notifications are not configured on the server")
	}
	vid := *visitorID(c)
	var n int
	if err := s.db.QueryRow(c.UserContext(), `SELECT count(*) FROM push_subscriptions WHERE visitor_id=$1`, vid).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		return fiber.NewError(400, "enable notifications on this device first")
	}
	if err := s.enqueue(c.UserContext(), []string{vid}, pushPayload{URL: "/#/requests", Text: map[string]pushText{
		"en": {Title: "The Warehouse", Body: "Notifications are working on this device."},
		"he": {Title: "המחסן", Body: "ההתראות פועלות במכשיר הזה."},
	}}); err != nil {
		return err
	}
	return c.SendStatus(202)
}

func truncate(s string, n int) string {
	s = strings.TrimSpace(s)
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n-1]) + "…"
}
