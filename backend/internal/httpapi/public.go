package httpapi

import (
	"errors"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// visitorID returns the signed-in visitor's id, or a staff member's visitor profile id, or nil.
func visitorID(c *fiber.Ctx) *string {
	if cl := currentClaims(c); cl != nil && cl.Role == roleVisitor {
		return &cl.Subject
	}
	if id, ok := c.Locals("visitorID").(string); ok {
		return &id
	}
	return nil
}

func (s *Server) activeWarehouse(c *fiber.Ctx) (Warehouse, error) {
	return one(c.UserContext(), s, "warehouse not found", pgx.RowToStructByPos[Warehouse],
		warehouseSelect+`WHERE slug=$1 AND active`, c.Params("slug"))
}

func (s *Server) listWarehouses(c *fiber.Ctx) error {
	cats, err := catsParam(c)
	if err != nil {
		return err
	}
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Warehouse], warehouseSelect+`WHERE active AND seller_id IS NULL AND `+warehouseHasCats("warehouses.id", "$1")+` ORDER BY `+promotedLast("warehouse", "warehouses.id")+`, name`, cats)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

func (s *Server) getWarehouse(c *fiber.Ctx) error {
	w, err := s.activeWarehouse(c)
	if err != nil {
		return err
	}
	return c.JSON(w)
}

func (s *Server) upcomingEvents(c *fiber.Ctx) error {
	cats, err := catsParam(c)
	if err != nil {
		return err
	}
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Event],
		eventSelect+`WHERE `+upcomingCondition+` AND `+warehouseHasCats("e.warehouse_id", "$2")+` ORDER BY `+promotedLast("sale", "e.id")+`, e.starts_at LIMIT 50`, visitorID(c), cats)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

func (s *Server) warehouseEvents(c *fiber.Ctx) error {
	w, err := s.activeWarehouse(c)
	if err != nil {
		return err
	}
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Event],
		eventSelect+`WHERE e.warehouse_id=$2 AND `+upcomingCondition+` ORDER BY `+promotedLast("sale", "e.id")+`, e.starts_at`, visitorID(c), w.ID)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// getEvent serves one published opening of an active warehouse, past ones included.
func (s *Server) getEvent(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "opening not found")
	}
	ev, err := one(c.UserContext(), s, "opening not found", pgx.RowToStructByPos[Event],
		eventSelect+`WHERE e.id=$2 AND e.status IN ('published','cancelled') AND warehouse_open(w)`, visitorID(c), id)
	if err != nil {
		return err
	}
	return c.JSON(ev)
}

func itemStatusFilter(v, fallback string) (string, error) {
	if v == "" {
		v = fallback
	}
	if err := oneOf("status", v, "available", "sold", "all"); err != nil {
		return "", err
	}
	return v, nil
}

func (s *Server) warehouseItems(c *fiber.Ctx) error {
	w, err := s.activeWarehouse(c)
	if err != nil {
		return err
	}
	status, err := itemStatusFilter(c.Query("status"), "available")
	if err != nil {
		return err
	}
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Item], itemSelect+`WHERE i.warehouse_id=$1 AND warehouse_open(w) AND i.approval='approved'
		AND ($2='all' OR i.status=$2) AND ($3='' OR i.category=$3)
		ORDER BY (i.status='sold'), `+promotedLast("item", "i.id")+`, COALESCE(i.sold_at, i.created_at) DESC LIMIT 500`, w.ID, status, c.Query("category"))
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// allItems lists items of every active warehouse, newest first: the home page feed.
func (s *Server) allItems(c *fiber.Ctx) error {
	status, err := itemStatusFilter(c.Query("status"), "available")
	if err != nil {
		return err
	}
	// Pages for endless scrolling: ?limit=&offset=; without them the first 200.
	limit, offset := c.QueryInt("limit", 200), c.QueryInt("offset", 0)
	if limit < 1 || limit > 200 || offset < 0 {
		return badRequest("limit must be 1-200 and offset 0 or more")
	}
	cats, err := catsParam(c)
	if err != nil {
		return err
	}
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Item], itemSelect+`WHERE warehouse_open(w) AND i.approval='approved'
		AND ($1='all' OR i.status=$1) AND ($2='' OR i.category=$2) AND (cardinality($5::text[])=0 OR i.category=ANY($5::text[]))
		ORDER BY (i.status='sold'), `+promotedLast("item", "i.id")+`, COALESCE(i.sold_at, i.created_at) DESC, i.id LIMIT $3 OFFSET $4`, status, c.Query("category"), limit, offset, cats)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

func (s *Server) warehouseCategories(c *fiber.Ctx) error {
	w, err := s.activeWarehouse(c)
	if err != nil {
		return err
	}
	list, err := many(c.UserContext(), s, pgx.RowTo[string], `SELECT DISTINCT category FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id WHERE w.id=$1 AND warehouse_open(w) AND i.approval='approved' ORDER BY 1`, w.ID)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

func (s *Server) getItem(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "item not found")
	}
	item, err := one(c.UserContext(), s, "item not found", pgx.RowToStructByPos[Item], itemSelect+`WHERE i.id=$1 AND warehouse_open(w) AND i.approval='approved'`, id)
	if err != nil {
		return err
	}
	return c.JSON(item)
}

func (s *Server) getImage(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "image not found")
	}
	var contentType string
	var data []byte
	err := s.db.QueryRow(c.UserContext(), `SELECT content_type, data FROM images WHERE id=$1`, id).Scan(&contentType, &data)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(404, "image not found")
	}
	if err != nil {
		return err
	}
	c.Set(fiber.HeaderContentType, contentType)
	c.Set(fiber.HeaderCacheControl, "public, max-age=31536000, immutable")
	c.Set("Cross-Origin-Resource-Policy", "cross-origin")
	return c.Send(data)
}

// setFavorite adds (PUT) or removes (DELETE) this device's heart on an item and returns the new count.
func (s *Server) setFavorite(c *fiber.Ctx) error {
	id, device := c.Params("id"), c.Get("X-Device-Id")
	if !isUUID(id) {
		return fiber.NewError(404, "item not found")
	}
	if !isUUID(device) {
		return fiber.NewError(400, "device id is missing")
	}
	ctx := c.UserContext()
	if _, err := one(ctx, s, "item not found", pgx.RowTo[string], `SELECT i.id::text FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id WHERE i.id=$1 AND warehouse_open(w) AND i.approval='approved'`, id); err != nil {
		return err
	}
	q := `INSERT INTO item_favorites(item_id, device_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`
	if c.Method() == fiber.MethodDelete {
		q = `DELETE FROM item_favorites WHERE item_id=$1 AND device_id=$2`
	}
	if _, err := s.db.Exec(ctx, q, id, device); err != nil {
		return err
	}
	var count int
	if err := s.db.QueryRow(ctx, `SELECT count(*)::int FROM item_favorites WHERE item_id=$1`, id).Scan(&count); err != nil {
		return err
	}
	return c.JSON(fiber.Map{"fav_count": count})
}

// POST /items/:id/discount-used: a visitor says they got the site discount (counted once per signed-in visitor).
func (s *Server) discountUsed(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "item not found")
	}
	tag, err := s.db.Exec(c.UserContext(), `INSERT INTO discount_uses(item_id, visitor_id)
		SELECT id, $2 FROM inventory_items WHERE id=$1 AND site_discount > 0 AND approval='approved'
		ON CONFLICT (item_id, visitor_id) WHERE visitor_id IS NOT NULL DO NOTHING`, id, visitorID(c))
	if err != nil {
		return err
	}
	var n int
	if err := s.db.QueryRow(c.UserContext(), `SELECT count(*) FROM discount_uses WHERE item_id=$1`, id).Scan(&n); err != nil {
		return err
	}
	if tag.RowsAffected() == 0 && n == 0 {
		return fiber.NewError(404, "item not found")
	}
	return c.JSON(fiber.Map{"discount_uses": n})
}
