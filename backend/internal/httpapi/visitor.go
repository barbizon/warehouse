package httpapi

import (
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
	vid, sid := pushOwner(c)
	_, err = s.db.Exec(c.UserContext(), `INSERT INTO push_subscriptions(endpoint, visitor_id, staff_id, p256dh, auth, lang) VALUES($1,$2,$3,$4,$5,$6)
		ON CONFLICT (endpoint) DO UPDATE SET visitor_id=EXCLUDED.visitor_id, staff_id=EXCLUDED.staff_id, p256dh=EXCLUDED.p256dh, auth=EXCLUDED.auth, lang=EXCLUDED.lang`,
		in.Endpoint, vid, sid, in.Keys.P256dh, in.Keys.Auth, in.Lang)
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
	vid, sid := pushOwner(c)
	if _, err := s.db.Exec(c.UserContext(), `DELETE FROM push_subscriptions WHERE endpoint=$1 AND (visitor_id=$2 OR staff_id=$3)`, in.Endpoint, vid, sid); err != nil {
		return err
	}
	return c.SendStatus(204)
}

func (s *Server) testPush(c *fiber.Ctx) error {
	if !s.cfg.PushEnabled() {
		return fiber.NewError(503, "push notifications are not configured on the server")
	}
	vid, sid := pushOwner(c)
	var n int
	if err := s.db.QueryRow(c.UserContext(), `SELECT count(*) FROM push_subscriptions WHERE visitor_id=$1 OR staff_id=$2`, vid, sid).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		return fiber.NewError(400, "enable notifications on this device first")
	}
	p := pushPayload{URL: "/#/requests", Text: map[string]pushText{
		"en": {Title: "The Warehouse", Body: "Notifications are working on this device."},
		"he": {Title: "המחסן", Body: "ההתראות פועלות במכשיר הזה."},
	}}
	var err error
	if vid != nil {
		err = s.enqueue(c.UserContext(), "", []string{*vid}, p)
	} else {
		p.URL = "/#/admin/requests"
		err = s.enqueueStaff(c.UserContext(), "", []string{*sid}, p)
	}
	if err != nil {
		return err
	}
	return c.SendStatus(202)
}

// pushOwner says whose device this is: a visitor's or a staff member's.
func pushOwner(c *fiber.Ctx) (visitor, staff *string) {
	cl := currentClaims(c)
	if cl.Role == roleVisitor {
		return &cl.Subject, nil
	}
	return nil, &cl.Subject
}

func truncate(s string, n int) string {
	s = strings.TrimSpace(s)
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n-1]) + "…"
}
