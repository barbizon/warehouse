package httpapi

import (
	"context"
	"errors"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// Users without a warehouse post items through a seller warehouse of their own that they never see.
// It is left out of the warehouse lists, starts on the Free plan, and its items wait for the main admin's approval.

func (s *Server) userItemsOn(ctx context.Context) (bool, error) {
	var v string
	err := s.db.QueryRow(ctx, `SELECT value FROM site_settings WHERE key='user_items'`).Scan(&v)
	return v == "on", err
}

// GET /platform/user_items
func (s *Server) getUserItems(c *fiber.Ctx) error {
	on, err := s.userItemsOn(c.UserContext())
	if err != nil {
		return err
	}
	return c.JSON(fiber.Map{"user_items": on})
}

// PUT /platform/user_items {"user_items": bool}
func (s *Server) setUserItems(c *fiber.Ctx) error {
	var in struct {
		UserItems bool `json:"user_items"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	v := "off"
	if in.UserItems {
		v = "on"
	}
	if _, err := s.db.Exec(c.UserContext(), `UPDATE site_settings SET value=$1 WHERE key='user_items'`, v); err != nil {
		return err
	}
	return c.JSON(fiber.Map{"user_items": in.UserItems})
}

// sellerWarehouse is the visitor's seller warehouse, or "" when they have not posted yet.
func (s *Server) sellerWarehouse(ctx context.Context, visitor string) (string, error) {
	var id string
	err := s.db.QueryRow(ctx, `SELECT id::text FROM warehouses WHERE seller_id=$1`, visitor).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return id, err
}

func (s *Server) createSellerWarehouse(ctx context.Context, visitor string) (string, error) {
	var name string
	if err := s.db.QueryRow(ctx, `SELECT display_name FROM visitors WHERE id=$1`, visitor).Scan(&name); err != nil {
		return "", err
	}
	slug, err := s.warehouseSlug(ctx, "", name)
	if err != nil {
		return "", err
	}
	// Two first posts at once make one warehouse.
	if _, err := s.db.Exec(ctx, `INSERT INTO warehouses(slug, name, seller_id, `+freePlanCols+`) SELECT $1,$2,$3, `+freePlanVals+`
		ON CONFLICT (seller_id) DO NOTHING`, slug, name, visitor); err != nil {
		return "", err
	}
	return s.sellerWarehouse(ctx, visitor)
}

// sellerScope lets the item and question handlers of owners serve a user without a warehouse.
// The warehouse is made by their first new item; new items are refused while the site switch is off.
func (s *Server) sellerScope(c *fiber.Ctx) error {
	cl := currentClaims(c)
	if cl == nil {
		return unauthenticated(c)
	}
	if cl.Role != roleVisitor {
		return fiber.NewError(403, "staff post from their warehouse")
	}
	ctx := c.UserContext()
	wid, err := s.sellerWarehouse(ctx, cl.Subject)
	if err != nil {
		return err
	}
	if c.Method() == fiber.MethodPost {
		on, err := s.userItemsOn(ctx)
		if err != nil {
			return err
		}
		if !on {
			return fiber.NewError(403, "posting items is not open to users")
		}
		if wid == "" {
			if wid, err = s.createSellerWarehouse(ctx, cl.Subject); err != nil {
				return err
			}
		}
	} else if wid == "" {
		return fiber.NewError(404, "item not found")
	}
	c.Locals("staff", staffInfo{ID: cl.Subject, Role: roleOwner, WarehouseID: &wid, Seller: true})
	c.Locals("wid", wid)
	return c.Next()
}

type myItems struct {
	Open      bool          `json:"open"`
	MaxPhotos int           `json:"max_photos"`
	Items     []Item        `json:"items"`
	Questions []ItemRequest `json:"questions"`
}

// GET /me/items: the user's items with the questions about them.
func (s *Server) myItems(c *fiber.Ctx) error {
	cl := currentClaims(c)
	if cl.Role != roleVisitor {
		return fiber.NewError(403, "staff post from their warehouse")
	}
	ctx := c.UserContext()
	out := myItems{Items: []Item{}, Questions: []ItemRequest{}}
	var err error
	if out.Open, err = s.userItemsOn(ctx); err != nil {
		return err
	}
	wid, err := s.sellerWarehouse(ctx, cl.Subject)
	if err != nil {
		return err
	}
	if wid == "" {
		if err := s.db.QueryRow(ctx, `SELECT photos_per_post FROM plans WHERE key='free'`).Scan(&out.MaxPhotos); err != nil {
			return err
		}
		return c.JSON(out)
	}
	l, err := s.loadLimits(ctx, wid)
	if err != nil {
		return err
	}
	out.MaxPhotos = l.Limits.PhotosPerPost
	if out.Items, err = many(ctx, s, pgx.RowToStructByPos[Item], itemSelect+`WHERE i.warehouse_id=$1 ORDER BY (i.status='sold'), i.created_at DESC LIMIT 500`, wid); err != nil {
		return err
	}
	if out.Questions, err = s.loadRequests(ctx, requestView{replyWarehouse: &wid, visitorName: true}, `WHERE r.warehouse_id=$1 ORDER BY (r.status='pending') DESC, r.created_at DESC LIMIT 200`, wid); err != nil {
		return err
	}
	return c.JSON(out)
}

// uploadUserImage: any signed-in account that may post can upload a photo.
func (s *Server) uploadUserImage(c *fiber.Ctx) error {
	cl := currentClaims(c)
	if cl.Role == roleVisitor {
		on, err := s.userItemsOn(c.UserContext())
		if err != nil {
			return err
		}
		if !on {
			wid, err := s.sellerWarehouse(c.UserContext(), cl.Subject)
			if err != nil {
				return err
			}
			if wid == "" {
				return fiber.NewError(403, "posting items is not open to users")
			}
		}
	}
	url, err := s.storeImage(c, cl.Subject)
	if err != nil {
		return err
	}
	return c.Status(201).JSON(fiber.Map{"url": url})
}

// GET /platform/pending-items: users' items waiting for approval, oldest first.
func (s *Server) pendingItems(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Item], itemSelect+`WHERE i.approval='pending' ORDER BY i.updated_at LIMIT 500`)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// POST /platform/pending-items/:id/approve
func (s *Server) approveItem(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "item not found")
	}
	ctx := c.UserContext()
	tag, err := s.db.Exec(ctx, `UPDATE inventory_items SET approval='approved', decline_reason='', reason_sent=false WHERE id=$1 AND approval='pending'`, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(404, "this request was already handled")
	}
	it, err := one(ctx, s, "item not found", pgx.RowToStructByPos[Item], itemSelect+`WHERE i.id=$1`, id)
	if err != nil {
		return err
	}
	s.notifySeller(ctx, "item_reviewed", it.WarehouseID, map[string]pushText{
		"en": {Title: "Your item is live", Body: it.Name},
		"he": {Title: "הפריט שלכם באתר", Body: it.Name},
	})
	s.notifyNewItem(ctx, it)
	return c.SendStatus(204)
}

// POST /platform/pending-items/:id/decline {"reason", "send_reason"}: also takes a live user item off the site.
func (s *Server) declineItem(c *fiber.Ctx) error {
	reason, send, err := readDecline(c)
	if err != nil {
		return err
	}
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "item not found")
	}
	ctx := c.UserContext()
	var wid, name string
	err = s.db.QueryRow(ctx, `UPDATE inventory_items i SET approval='declined', decline_reason=$2, reason_sent=$3 FROM warehouses w
		WHERE i.id=$1 AND w.id=i.warehouse_id AND w.seller_id IS NOT NULL RETURNING i.warehouse_id::text, i.name`, id, reason, send).Scan(&wid, &name)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(404, "item not found")
	}
	if err != nil {
		return err
	}
	s.notifySeller(ctx, "item_reviewed", wid, map[string]pushText{
		"en": {Title: "Your item was not approved", Body: declineBody(name, reason, send)},
		"he": {Title: "הפריט שלכם לא אושר", Body: declineBody(name, reason, send)},
	})
	return c.SendStatus(204)
}

// notifySeller pushes to the user behind a seller warehouse; other warehouses have none.
func (s *Server) notifySeller(ctx context.Context, kind, warehouseID string, text map[string]pushText) {
	if !s.notifyOn(ctx, kind) {
		return
	}
	ids, err := many(ctx, s, pgx.RowTo[string], `SELECT seller_id::text FROM warehouses WHERE id=$1 AND seller_id IS NOT NULL`, warehouseID)
	if err == nil {
		err = s.enqueue(ctx, kind, ids, pushPayload{URL: "/#/my-items", Text: text})
	}
	if err != nil {
		logf("push: queue %s for warehouse %s: %v", kind, warehouseID, err)
	}
}

// notifyPendingItem tells the main admin a user's item waits for approval.
func (s *Server) notifyPendingItem(ctx context.Context, it Item) {
	if !s.notifyOn(ctx, "item_pending") {
		return
	}
	ids, err := many(ctx, s, pgx.RowTo[string], `SELECT id::text FROM staff_accounts WHERE role='superadmin'`)
	if err == nil {
		err = s.enqueueStaff(ctx, "item_pending", ids, pushPayload{URL: "/#/admin?tab=warehouses", Text: map[string]pushText{
			"en": {Title: "An item is waiting for approval", Body: it.Name + " · " + it.WarehouseName},
			"he": {Title: "פריט מחכה לאישור", Body: it.Name + " · " + it.WarehouseName},
		}})
	}
	if err != nil {
		logf("push: queue pending item %s: %v", it.ID, err)
	}
}
