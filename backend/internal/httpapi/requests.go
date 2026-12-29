package httpapi

import (
	"context"
	"errors"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// A request asked from the home page is general: it belongs to no warehouse, every owner sees it and may answer once.
// A question asked on an item's or a sale's page belongs to that warehouse. Only the asking visitor sees the answers.

func (s *Server) createRequest(c *fiber.Ctx) error {
	var in struct {
		ItemID      *string `json:"item_id"`
		EventID     *string `json:"event_id"`
		Description string  `json:"description"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	desc, err := requiredText("description", in.Description, 3000)
	if err != nil {
		return err
	}
	if in.ItemID != nil && *in.ItemID == "" {
		in.ItemID = nil
	}
	if in.EventID != nil && *in.EventID == "" {
		in.EventID = nil
	}
	if in.ItemID != nil && in.EventID != nil {
		return fiber.NewError(400, "ask about an item or a sale, not both")
	}
	var warehouseID *string
	if in.ItemID != nil {
		if warehouseID, err = s.askTarget(c, *in.ItemID, "item not found",
			`SELECT i.warehouse_id::text, i.questions_allowed FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id WHERE i.id=$1 AND warehouse_open(w) AND i.approval='approved'`); err != nil {
			return err
		}
	}
	if in.EventID != nil {
		if warehouseID, err = s.askTarget(c, *in.EventID, "opening not found",
			`SELECT e.warehouse_id::text, e.questions_allowed FROM opening_events e JOIN warehouses w ON w.id=e.warehouse_id
			WHERE e.id=$1 AND warehouse_open(w) AND e.status IN ('published','cancelled')`); err != nil {
			return err
		}
	}
	if warehouseID != nil {
		if cl := currentClaims(c); cl.Role == roleOwner {
			var own bool
			if err = s.db.QueryRow(c.UserContext(), `SELECT EXISTS(SELECT 1 FROM staff_warehouses WHERE staff_id=$1 AND warehouse_id=$2::uuid)`, cl.Subject, *warehouseID).Scan(&own); err != nil {
				return err
			}
			if own {
				return fiber.NewError(403, "this is your own warehouse")
			}
		}
	}
	var id string
	err = s.db.QueryRow(c.UserContext(), `INSERT INTO item_requests(warehouse_id, visitor_id, item_id, event_id, description)
		VALUES($1,$2,$3,$4,$5) RETURNING id::text`, warehouseID, *visitorID(c), in.ItemID, in.EventID, desc).Scan(&id)
	if err != nil {
		return err
	}
	r, err := s.requestByID(c.UserContext(), requestView{}, id)
	if err != nil {
		return err
	}
	s.notifyStaff(c.UserContext(), r)
	return c.Status(201).JSON(r)
}

// askTarget finds the warehouse of the item or sale a question is about, and refuses it when the owner turned questions off.
func (s *Server) askTarget(c *fiber.Ctx, id, notFound, query string) (*string, error) {
	var wid string
	var open bool
	if !isUUID(id) {
		return nil, fiber.NewError(404, notFound)
	}
	err := s.db.QueryRow(c.UserContext(), query, id).Scan(&wid, &open)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, fiber.NewError(404, notFound)
	}
	if err != nil {
		return nil, err
	}
	if !open {
		return nil, fiber.NewError(403, "questions are turned off here")
	}
	return &wid, nil
}

// notifyStaff tells owners about a new request (only warehouses whose plan includes notifications): the item's warehouse for an item question,
// the warehouses the main admin chose for a general request.
func (s *Server) notifyStaff(ctx context.Context, r ItemRequest) {
	kind := "new_request"
	if r.Item != nil || r.Sale != nil {
		kind = "item_question"
	}
	if !s.notifyOn(ctx, kind) {
		return
	}
	if r.Item != nil {
		// A user's item has no owner account to tell; tell the user.
		var wid string
		if err := s.db.QueryRow(ctx, `SELECT warehouse_id::text FROM item_requests WHERE id=$1`, r.ID).Scan(&wid); err == nil {
			s.notifySeller(ctx, kind, wid, map[string]pushText{
				"en": {Title: "Question about " + r.Item.Name, Body: truncate(r.Description, 140)},
				"he": {Title: "שאלה על " + r.Item.Name, Body: truncate(r.Description, 140)},
			})
		}
	}
	var rows pgx.Rows
	var err error
	if r.Item != nil || r.Sale != nil {
		rows, err = s.db.Query(ctx, `SELECT sw.staff_id::text FROM staff_warehouses sw JOIN item_requests r ON r.warehouse_id=sw.warehouse_id
			JOIN warehouses w ON w.id=sw.warehouse_id
			WHERE r.id=$1 AND (w.allow_notify OR w.trusted)`, r.ID)
	} else {
		rows, err = s.db.Query(ctx, `SELECT DISTINCT sw.staff_id::text FROM staff_warehouses sw JOIN warehouses w ON w.id=sw.warehouse_id
			WHERE w.active AND w.notify_requests AND (w.allow_notify OR w.trusted)
			AND NOT EXISTS (SELECT 1 FROM item_requests r JOIN visitors v ON v.id=r.visitor_id WHERE r.id=$1 AND v.staff_id=sw.staff_id)`, r.ID)
	}
	if err == nil {
		var ids []string
		ids, err = pgx.CollectRows(rows, pgx.RowTo[string])
		if err == nil {
			title := map[string]string{"en": "Someone is looking for something", "he": "מישהו מחפש משהו"}
			about := r.Item
			if about == nil {
				about = r.Sale
			}
			if about != nil {
				title = map[string]string{"en": "Question about " + about.Name, "he": "שאלה על " + about.Name}
			}
			err = s.enqueueStaff(ctx, kind, ids, pushPayload{URL: "/#/admin/requests", Text: map[string]pushText{
				"en": {Title: title["en"], Body: truncate(r.Description, 140)},
				"he": {Title: title["he"], Body: truncate(r.Description, 140)},
			}})
		}
	}
	if err != nil {
		logf("push: queue staff notice for request %s: %v", r.ID, err)
	}
}

func (s *Server) myRequests(c *fiber.Ctx) error {
	list, err := s.loadRequests(c.UserContext(), requestView{}, `WHERE r.visitor_id=$1 ORDER BY r.created_at DESC`, *visitorID(c))
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// staffView: owners see only their own warehouse's answer; the main admin sees every answer and the visitor's email.
func staffView(st staffInfo) requestView {
	if st.Role == roleSuperadmin {
		return requestView{visitorName: true, visitorEmail: true}
	}
	return requestView{replyWarehouse: st.WarehouseID, visitorName: true}
}

func (s *Server) staffRequests(c *fiber.Ctx) error {
	st := currentStaff(c)
	list, err := s.loadRequests(c.UserContext(), staffView(st), `WHERE (r.warehouse_id IS NULL OR $1::uuid IS NULL OR r.warehouse_id=$1::uuid)
		AND r.visitor_id IS DISTINCT FROM (SELECT id FROM visitors WHERE staff_id=$2)
		ORDER BY (r.status='pending') DESC, r.created_at DESC LIMIT 500`, st.WarehouseID, st.ID)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// unseenRequests counts requests this staff member can see that arrived since they last opened the requests page.
func (s *Server) unseenRequests(c *fiber.Ctx) error {
	st := currentStaff(c)
	var n int
	err := s.db.QueryRow(c.UserContext(), `SELECT count(*) FROM item_requests r, staff_accounts st
		WHERE st.id=$1 AND r.created_at > st.requests_seen_at AND (r.warehouse_id IS NULL OR $2::uuid IS NULL OR r.warehouse_id=$2::uuid)
		AND r.visitor_id IS DISTINCT FROM (SELECT id FROM visitors WHERE staff_id=$1)`,
		st.ID, st.WarehouseID).Scan(&n)
	if err != nil {
		return err
	}
	return c.JSON(fiber.Map{"count": n})
}

func (s *Server) markRequestsSeen(c *fiber.Ctx) error {
	if _, err := s.db.Exec(c.UserContext(), `UPDATE staff_accounts SET requests_seen_at=now() WHERE id=$1`, currentStaff(c).ID); err != nil {
		return err
	}
	return c.SendStatus(204)
}

// visibleRequest loads the request's visitor and warehouse if this staff member may see it.
func (s *Server) visibleRequest(c *fiber.Ctx) (visitor string, warehouseID *string, err error) {
	id := c.Params("id")
	st := currentStaff(c)
	if isUUID(id) {
		err = s.db.QueryRow(c.UserContext(), `SELECT visitor_id::text, warehouse_id::text FROM item_requests WHERE id=$1`, id).Scan(&visitor, &warehouseID)
		if err == nil && ((warehouseID == nil && !st.Seller) || st.Role == roleSuperadmin || (st.WarehouseID != nil && *st.WarehouseID == *warehouseID)) {
			return visitor, warehouseID, nil
		}
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return "", nil, err
		}
	}
	return "", nil, fiber.NewError(404, "request not found")
}

func (s *Server) replyRequest(c *fiber.Ctx) error {
	st := currentStaff(c)
	if st.Role != roleOwner || st.WarehouseID == nil {
		return fiber.NewError(403, "only a warehouse owner can answer requests")
	}
	var in struct {
		Message  string   `json:"message"`
		Price    *float64 `json:"price"`
		Currency string   `json:"currency"`
		PhotoURL string   `json:"photo_url"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	var err error
	if in.Message, err = requiredText("message", in.Message, 3000); err != nil {
		return err
	}
	if err = checkPrice(in.Price); err != nil {
		return err
	}
	if in.Currency, err = s.currency(in.Currency); err != nil {
		return err
	}
	if in.PhotoURL, err = s.imageURL("photo", in.PhotoURL); err != nil {
		return err
	}
	visitor, _, err := s.visibleRequest(c)
	if err != nil {
		return err
	}
	id := c.Params("id")
	var warehouseName string
	err = pgx.BeginFunc(c.UserContext(), s.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(c.UserContext(), `INSERT INTO request_replies(request_id, warehouse_id, message, price, currency, photo_url) VALUES($1,$2,$3,$4,$5,$6)
			ON CONFLICT (request_id, warehouse_id) DO UPDATE SET message=EXCLUDED.message, price=EXCLUDED.price, currency=EXCLUDED.currency,
			photo_url=EXCLUDED.photo_url, updated_at=now()`, id, *st.WarehouseID, in.Message, in.Price, in.Currency, in.PhotoURL); err != nil {
			return err
		}
		if _, err := tx.Exec(c.UserContext(), `UPDATE item_requests SET status='answered', updated_at=now() WHERE id=$1 AND status='pending'`, id); err != nil {
			return err
		}
		return tx.QueryRow(c.UserContext(), `SELECT name FROM warehouses WHERE id=$1`, *st.WarehouseID).Scan(&warehouseName)
	})
	if err != nil {
		return err
	}
	if !s.notifyOn(c.UserContext(), "request_reply") {
		// switched off by the main admin
	} else if err = s.enqueue(c.UserContext(), "request_reply", []string{visitor}, pushPayload{URL: "/#/requests", Text: map[string]pushText{
		"en": {Title: warehouseName + " has an answer for you", Body: truncate(in.Message, 140)},
		"he": {Title: "תשובה חדשה מ" + warehouseName, Body: truncate(in.Message, 140)},
	}}); err != nil {
		logf("push: queue reply %s: %v", id, err)
	}
	r, err := s.requestByID(c.UserContext(), staffView(st), id)
	if err != nil {
		return err
	}
	return c.JSON(r)
}

// setRequestStatus: the main admin may close or reopen any request, an owner only questions about their own items and sales.
func (s *Server) setRequestStatus(c *fiber.Ctx) error {
	var in struct {
		Status string `json:"status"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := oneOf("status", in.Status, "pending", "answered", "closed"); err != nil {
		return err
	}
	_, warehouseID, err := s.visibleRequest(c)
	if err != nil {
		return err
	}
	st := currentStaff(c)
	if st.Role != roleSuperadmin && warehouseID == nil {
		return fiber.NewError(403, "only the main admin can close general requests")
	}
	if _, err := s.db.Exec(c.UserContext(), `UPDATE item_requests SET status=$2, updated_at=now() WHERE id=$1`, c.Params("id"), in.Status); err != nil {
		return err
	}
	r, err := s.requestByID(c.UserContext(), staffView(st), c.Params("id"))
	if err != nil {
		return err
	}
	return c.JSON(r)
}

// setWarehouseNotify turns automatic new-request notifications on or off for a warehouse's owners.
func (s *Server) setWarehouseNotify(c *fiber.Ctx) error {
	var in struct {
		Notify bool `json:"notify_requests"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "warehouse not found")
	}
	w, err := one(c.UserContext(), s, "warehouse not found", pgx.RowToStructByPos[Warehouse],
		`UPDATE warehouses SET notify_requests=$2 WHERE id=$1 RETURNING `+warehouseCols, id, in.Notify)
	if err != nil {
		return err
	}
	return c.JSON(w)
}
