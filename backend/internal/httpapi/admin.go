package httpapi

import (
	"context"
	"io"
	"net/http"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

func (s *Server) adminWarehouse(c *fiber.Ctx) error {
	wid := scopedWarehouse(c)
	w, err := one(c.UserContext(), s, "warehouse not found", pgx.RowToStructByPos[Warehouse], warehouseSelect+`WHERE id=$1`, wid)
	if err != nil {
		return err
	}
	var stats struct {
		UpcomingEvents  int `json:"upcoming_events"`
		AvailableItems  int `json:"available_items"`
		SoldItems       int `json:"sold_items"`
		PendingRequests int `json:"pending_requests"`
	}
	err = s.db.QueryRow(c.UserContext(), `SELECT
		(SELECT count(*) FROM opening_events WHERE warehouse_id=$1 AND status='published' AND COALESCE(ends_at, starts_at) > now()),
		(SELECT count(*) FROM inventory_items WHERE warehouse_id=$1 AND status='available'),
		(SELECT count(*) FROM inventory_items WHERE warehouse_id=$1 AND status='sold'),
		(SELECT count(*) FROM item_requests WHERE warehouse_id=$1 AND status='pending')`, wid).
		Scan(&stats.UpcomingEvents, &stats.AvailableItems, &stats.SoldItems, &stats.PendingRequests)
	if err != nil {
		return err
	}
	return c.JSON(fiber.Map{"id": w.ID, "slug": w.Slug, "name": w.Name, "tagline": w.Tagline, "description": w.Description,
		"address": w.Address, "active": w.Active, "stats": stats})
}

type warehouseInput struct {
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Tagline     string `json:"tagline"`
	Description string `json:"description"`
	Address     string `json:"address"`
}

func (in *warehouseInput) validate() error {
	var err error
	if in.Name, err = requiredText("name", in.Name, 100); err != nil {
		return err
	}
	if in.Tagline, err = optionalText("tagline", in.Tagline, 200); err != nil {
		return err
	}
	if in.Description, err = optionalText("description", in.Description, 4000); err != nil {
		return err
	}
	in.Address, err = optionalText("address", in.Address, 300)
	return err
}

func (s *Server) updateWarehouse(c *fiber.Ctx) error {
	var in warehouseInput
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := in.validate(); err != nil {
		return err
	}
	w, err := one(c.UserContext(), s, "warehouse not found", pgx.RowToStructByPos[Warehouse],
		`UPDATE warehouses SET name=$2, tagline=$3, description=$4, address=$5 WHERE id=$1 RETURNING id::text, slug, name, tagline, description, address, active`,
		scopedWarehouse(c), in.Name, in.Tagline, in.Description, in.Address)
	if err != nil {
		return err
	}
	return c.JSON(w)
}

// ---- openings ----

type eventInput struct {
	Title       string   `json:"title"`
	Description string   `json:"description"`
	ImageURL    string   `json:"image_url"`
	PhotoURLs   []string `json:"photo_urls"`
	StartsAt    string   `json:"starts_at"`
	EndsAt      string   `json:"ends_at"`
	Status      string   `json:"status"`
	starts      *time.Time
	ends        *time.Time
}

func (s *Server) validateEvent(in *eventInput) error {
	var err error
	if in.Title, err = requiredText("title", in.Title, 150); err != nil {
		return err
	}
	if in.Description, err = optionalText("description", in.Description, 4000); err != nil {
		return err
	}
	if in.ImageURL, err = s.imageURL("image_url", in.ImageURL); err != nil {
		return err
	}
	if in.PhotoURLs, err = s.photoList(in.PhotoURLs); err != nil {
		return err
	}
	// Older clients send one image_url; the first photo is always the cover.
	if len(in.PhotoURLs) == 0 && in.ImageURL != "" {
		in.PhotoURLs = []string{in.ImageURL}
	}
	in.ImageURL = ""
	if len(in.PhotoURLs) > 0 {
		in.ImageURL = in.PhotoURLs[0]
	}
	if in.starts, err = parseTime("starts_at", in.StartsAt, true); err != nil {
		return err
	}
	if in.ends, err = parseTime("ends_at", in.EndsAt, false); err != nil {
		return err
	}
	if in.ends != nil && !in.ends.After(*in.starts) {
		return badRequest("the end time must be after the start time")
	}
	if in.Status == "" {
		in.Status = "published"
	}
	return oneOf("status", in.Status, "draft", "published", "cancelled")
}

// photoList validates up to 12 photo URLs and drops empty ones.
func (s *Server) photoList(urls []string) ([]string, error) {
	if len(urls) > 12 {
		return nil, badRequest("at most 12 photos are allowed")
	}
	photos := make([]string, 0, len(urls))
	for i := range urls {
		u, err := s.imageURL("photo", urls[i])
		if err != nil {
			return nil, err
		}
		if u != "" {
			photos = append(photos, u)
		}
	}
	return photos, nil
}

func (s *Server) eventByID(ctx context.Context, wid, id string) (Event, error) {
	return one(ctx, s, "opening not found", pgx.RowToStructByPos[Event], eventSelect+`WHERE e.id=$2 AND e.warehouse_id=$3`, nil, id, wid)
}

func (s *Server) adminEvents(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Event], eventSelect+`WHERE e.warehouse_id=$2 ORDER BY e.starts_at DESC LIMIT 300`, nil, scopedWarehouse(c))
	if err != nil {
		return err
	}
	return c.JSON(list)
}

func (s *Server) createEvent(c *fiber.Ctx) error {
	var in eventInput
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := s.validateEvent(&in); err != nil {
		return err
	}
	wid := scopedWarehouse(c)
	var id string
	err := s.db.QueryRow(c.UserContext(), `INSERT INTO opening_events(warehouse_id, title, description, image_url, starts_at, ends_at, status, photo_urls)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id::text`, wid, in.Title, in.Description, in.ImageURL, in.starts, in.ends, in.Status, in.PhotoURLs).Scan(&id)
	if err != nil {
		return err
	}
	ev, err := s.eventByID(c.UserContext(), wid, id)
	if err != nil {
		return err
	}
	if ev.Status == "published" {
		s.notifyNewOpening(c.UserContext(), ev)
	}
	return c.Status(201).JSON(ev)
}

func (s *Server) updateEvent(c *fiber.Ctx) error {
	var in eventInput
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := s.validateEvent(&in); err != nil {
		return err
	}
	wid, id := scopedWarehouse(c), c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "opening not found")
	}
	var wasPublished bool
	err := s.db.QueryRow(c.UserContext(), `UPDATE opening_events e SET title=$3, description=$4, image_url=$5, starts_at=$6, ends_at=$7, status=$8, photo_urls=$9, updated_at=now()
		FROM (SELECT status FROM opening_events WHERE id=$1 AND warehouse_id=$2 FOR UPDATE) old
		WHERE e.id=$1 AND e.warehouse_id=$2 RETURNING old.status='published'`,
		id, wid, in.Title, in.Description, in.ImageURL, in.starts, in.ends, in.Status, in.PhotoURLs).Scan(&wasPublished)
	if err == pgx.ErrNoRows {
		return fiber.NewError(404, "opening not found")
	}
	if err != nil {
		return err
	}
	ev, err := s.eventByID(c.UserContext(), wid, id)
	if err != nil {
		return err
	}
	if ev.Status == "published" && !wasPublished {
		s.notifyNewOpening(c.UserContext(), ev)
	}
	return c.JSON(ev)
}

// notifyNewOpening pushes to visitors who already RSVP'd to or asked this warehouse something.
func (s *Server) notifyNewOpening(ctx context.Context, ev Event) {
	if ev.StartsAt.Before(time.Now()) {
		return
	}
	ids, err := many(ctx, s, pgx.RowTo[string], `SELECT DISTINCT p.visitor_id::text FROM push_subscriptions p WHERE p.visitor_id IN (
		SELECT a.visitor_id FROM attendance a JOIN opening_events e ON e.id=a.event_id WHERE e.warehouse_id=$1
		UNION SELECT visitor_id FROM item_requests WHERE warehouse_id=$1)`, ev.WarehouseID)
	if err == nil {
		at := ev.StartsAt.In(israelTime)
		err = s.enqueue(ctx, ids, pushPayload{URL: "/#/w/" + ev.WarehouseSlug, Text: map[string]pushText{
			"en": {Title: ev.WarehouseName + ": new opening day", Body: ev.Title + " — " + at.Format("Mon 2 Jan, 15:04")},
			"he": {Title: ev.WarehouseName + ": יום פתיחה חדש", Body: ev.Title + " — " + at.Format("02.01 בשעה 15:04")},
		}})
	}
	if err != nil {
		// The opening is saved; a failed notification must not undo it.
		logf("push: queue opening %s: %v", ev.ID, err)
	}
}

func (s *Server) deleteEvent(c *fiber.Ctx) error {
	return s.deleteScoped(c, "opening_events", "opening not found")
}

func (s *Server) eventAttendance(c *fiber.Ctx) error {
	wid, id := scopedWarehouse(c), c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "opening not found")
	}
	if _, err := s.eventByID(c.UserContext(), wid, id); err != nil {
		return err
	}
	type attendee struct {
		VisitorName  string    `json:"visitor_name"`
		VisitorEmail string    `json:"visitor_email"`
		Status       string    `json:"status"`
		UpdatedAt    time.Time `json:"updated_at"`
	}
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[attendee], `SELECT v.display_name, v.email, a.status, a.updated_at
		FROM attendance a JOIN visitors v ON v.id=a.visitor_id WHERE a.event_id=$1 ORDER BY a.status, lower(v.display_name)`, id)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// deleteScoped deletes a row of table by :id, only inside the scoped warehouse.
func (s *Server) deleteScoped(c *fiber.Ctx, table, notFound string) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, notFound)
	}
	tag, err := s.db.Exec(c.UserContext(), `DELETE FROM `+table+` WHERE id=$1 AND warehouse_id=$2`, id, scopedWarehouse(c))
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(404, notFound)
	}
	return c.SendStatus(204)
}

// ---- inventory ----

type itemInput struct {
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Category    string   `json:"category"`
	Price       *float64 `json:"price"`
	Currency    string   `json:"currency"`
	Status      string   `json:"status"`
	PhotoURLs   []string `json:"photo_urls"`
}

// itemCategories is the fixed category list; the frontend translates each key.
// An item saved without a category is "unspecified".
var itemCategories = []string{"furniture", "tableware", "kitchen", "lighting", "decor", "textiles", "unspecified"}

func (s *Server) validateItem(in *itemInput) error {
	var err error
	if in.Name, err = requiredText("name", in.Name, 120); err != nil {
		return err
	}
	if in.Description, err = optionalText("description", in.Description, 4000); err != nil {
		return err
	}
	if in.Category == "" {
		in.Category = "unspecified"
	}
	if err = oneOf("category", in.Category, itemCategories...); err != nil {
		return err
	}
	if err = checkPrice(in.Price); err != nil {
		return err
	}
	if in.Currency, err = s.currency(in.Currency); err != nil {
		return err
	}
	if in.Status == "" {
		in.Status = "available"
	}
	if err = oneOf("status", in.Status, "available", "sold"); err != nil {
		return err
	}
	in.PhotoURLs, err = s.photoList(in.PhotoURLs)
	return err
}

func (s *Server) itemByID(ctx context.Context, wid, id string) (Item, error) {
	return one(ctx, s, "item not found", pgx.RowToStructByPos[Item], itemSelect+`WHERE i.id=$1 AND i.warehouse_id=$2`, id, wid)
}

func (s *Server) adminItems(c *fiber.Ctx) error {
	status, err := itemStatusFilter(c.Query("status"), "all")
	if err != nil {
		return err
	}
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Item], itemSelect+`WHERE i.warehouse_id=$1 AND ($2='all' OR i.status=$2)
		ORDER BY (i.status='sold'), i.created_at DESC LIMIT 1000`, scopedWarehouse(c), status)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

func (s *Server) createItem(c *fiber.Ctx) error {
	var in itemInput
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := s.validateItem(&in); err != nil {
		return err
	}
	wid := scopedWarehouse(c)
	var id string
	err := s.db.QueryRow(c.UserContext(), `INSERT INTO inventory_items(warehouse_id, name, description, category, price, currency, status, photo_urls, sold_at)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $7='sold' THEN now() END) RETURNING id::text`,
		wid, in.Name, in.Description, in.Category, in.Price, in.Currency, in.Status, in.PhotoURLs).Scan(&id)
	if err != nil {
		return err
	}
	item, err := s.itemByID(c.UserContext(), wid, id)
	if err != nil {
		return err
	}
	return c.Status(201).JSON(item)
}

func (s *Server) updateItem(c *fiber.Ctx) error {
	var in itemInput
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := s.validateItem(&in); err != nil {
		return err
	}
	wid, id := scopedWarehouse(c), c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "item not found")
	}
	tag, err := s.db.Exec(c.UserContext(), `UPDATE inventory_items SET name=$3, description=$4, category=$5, price=$6, currency=$7, status=$8,
		photo_urls=$9, sold_at=CASE WHEN $8='sold' THEN COALESCE(sold_at, now()) END, updated_at=now() WHERE id=$1 AND warehouse_id=$2`,
		id, wid, in.Name, in.Description, in.Category, in.Price, in.Currency, in.Status, in.PhotoURLs)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(404, "item not found")
	}
	item, err := s.itemByID(c.UserContext(), wid, id)
	if err != nil {
		return err
	}
	return c.JSON(item)
}

func (s *Server) setItemStatus(c *fiber.Ctx) error {
	var in struct {
		Status string `json:"status"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := oneOf("status", in.Status, "available", "sold"); err != nil {
		return err
	}
	wid, id := scopedWarehouse(c), c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "item not found")
	}
	tag, err := s.db.Exec(c.UserContext(), `UPDATE inventory_items SET status=$3, sold_at=CASE WHEN $3='sold' THEN COALESCE(sold_at, now()) END,
		updated_at=now() WHERE id=$1 AND warehouse_id=$2`, id, wid, in.Status)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(404, "item not found")
	}
	item, err := s.itemByID(c.UserContext(), wid, id)
	if err != nil {
		return err
	}
	return c.JSON(item)
}

func (s *Server) deleteItem(c *fiber.Ctx) error {
	return s.deleteScoped(c, "inventory_items", "item not found")
}

// ---- announcements ----

type announcementInput struct {
	Title    string `json:"title"`
	Body     string `json:"body"`
	ImageURL string `json:"image_url"`
}

func (s *Server) validateAnnouncement(in *announcementInput) error {
	var err error
	if in.Title, err = requiredText("title", in.Title, 150); err != nil {
		return err
	}
	if in.Body, err = optionalText("text", in.Body, 6000); err != nil {
		return err
	}
	in.ImageURL, err = s.imageURL("image_url", in.ImageURL)
	return err
}

func (s *Server) adminAnnouncements(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Announcement], announcementSelect+`WHERE warehouse_id=$1 ORDER BY published_at DESC`, scopedWarehouse(c))
	if err != nil {
		return err
	}
	return c.JSON(list)
}

func (s *Server) createAnnouncement(c *fiber.Ctx) error {
	var in announcementInput
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := s.validateAnnouncement(&in); err != nil {
		return err
	}
	a, err := one(c.UserContext(), s, "announcement not found", pgx.RowToStructByPos[Announcement],
		`INSERT INTO announcements(warehouse_id, title, body, image_url) VALUES($1,$2,$3,$4)
		RETURNING id::text, warehouse_id::text, title, body, image_url, published_at`, scopedWarehouse(c), in.Title, in.Body, in.ImageURL)
	if err != nil {
		return err
	}
	return c.Status(201).JSON(a)
}

func (s *Server) updateAnnouncement(c *fiber.Ctx) error {
	var in announcementInput
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := s.validateAnnouncement(&in); err != nil {
		return err
	}
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "announcement not found")
	}
	a, err := one(c.UserContext(), s, "announcement not found", pgx.RowToStructByPos[Announcement],
		`UPDATE announcements SET title=$3, body=$4, image_url=$5, updated_at=now() WHERE id=$1 AND warehouse_id=$2
		RETURNING id::text, warehouse_id::text, title, body, image_url, published_at`, id, scopedWarehouse(c), in.Title, in.Body, in.ImageURL)
	if err != nil {
		return err
	}
	return c.JSON(a)
}

func (s *Server) deleteAnnouncement(c *fiber.Ctx) error {
	return s.deleteScoped(c, "announcements", "announcement not found")
}

// ---- requests ----

func (s *Server) adminRequests(c *fiber.Ctx) error {
	rows, err := s.db.Query(c.UserContext(), requestSelect+`WHERE r.warehouse_id=$1
		ORDER BY (r.status='pending') DESC, r.created_at DESC LIMIT 500`, scopedWarehouse(c))
	if err != nil {
		return err
	}
	list, err := scanRequests(rows, true)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

func (s *Server) scopedRequest(c *fiber.Ctx) (string, string, error) {
	id := c.Params("id")
	var visitor, warehouseName string
	if isUUID(id) {
		err := s.db.QueryRow(c.UserContext(), `SELECT r.visitor_id::text, w.name FROM item_requests r JOIN warehouses w ON w.id=r.warehouse_id
			WHERE r.id=$1 AND r.warehouse_id=$2`, id, scopedWarehouse(c)).Scan(&visitor, &warehouseName)
		if err == nil {
			return visitor, warehouseName, nil
		}
		if err != pgx.ErrNoRows {
			return "", "", err
		}
	}
	return "", "", fiber.NewError(404, "request not found")
}

func (s *Server) replyRequest(c *fiber.Ctx) error {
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
	visitor, warehouseName, err := s.scopedRequest(c)
	if err != nil {
		return err
	}
	id := c.Params("id")
	err = pgx.BeginFunc(c.UserContext(), s.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(c.UserContext(), `INSERT INTO request_replies(request_id, message, price, currency, photo_url) VALUES($1,$2,$3,$4,$5)
			ON CONFLICT (request_id) DO UPDATE SET message=EXCLUDED.message, price=EXCLUDED.price, currency=EXCLUDED.currency,
			photo_url=EXCLUDED.photo_url, updated_at=now()`, id, in.Message, in.Price, in.Currency, in.PhotoURL); err != nil {
			return err
		}
		_, err := tx.Exec(c.UserContext(), `UPDATE item_requests SET status='answered', updated_at=now() WHERE id=$1`, id)
		return err
	})
	if err != nil {
		return err
	}
	if err = s.enqueue(c.UserContext(), []string{visitor}, pushPayload{URL: "/#/requests", Text: map[string]pushText{
		"en": {Title: warehouseName + " replied to your request", Body: truncate(in.Message, 140)},
		"he": {Title: "תשובה חדשה מ" + warehouseName, Body: truncate(in.Message, 140)},
	}}); err != nil {
		logf("push: queue reply %s: %v", id, err)
	}
	r, err := s.requestByID(c.UserContext(), id, true)
	if err != nil {
		return err
	}
	return c.JSON(r)
}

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
	if _, _, err := s.scopedRequest(c); err != nil {
		return err
	}
	if _, err := s.db.Exec(c.UserContext(), `UPDATE item_requests SET status=$2, updated_at=now() WHERE id=$1`, c.Params("id"), in.Status); err != nil {
		return err
	}
	r, err := s.requestByID(c.UserContext(), c.Params("id"), true)
	if err != nil {
		return err
	}
	return c.JSON(r)
}

// ---- images ----

var allowedImageTypes = map[string]bool{"image/jpeg": true, "image/png": true, "image/webp": true, "image/gif": true}

func (s *Server) uploadImage(c *fiber.Ctx) error {
	fh, err := c.FormFile("file")
	if err != nil {
		return badRequest("choose a photo to upload")
	}
	if fh.Size > maxImageBytes {
		return badRequest("the photo is too large (maximum 5 MB)")
	}
	f, err := fh.Open()
	if err != nil {
		return err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxImageBytes+1))
	if err != nil {
		return err
	}
	if len(data) > maxImageBytes {
		return badRequest("the photo is too large (maximum 5 MB)")
	}
	contentType := http.DetectContentType(data)
	if !allowedImageTypes[contentType] {
		return badRequest("only JPEG, PNG, WebP or GIF photos can be uploaded")
	}
	var id string
	err = s.db.QueryRow(c.UserContext(), `INSERT INTO images(content_type, data, uploaded_by) VALUES($1,$2,$3) RETURNING id::text`,
		contentType, data, currentStaff(c).ID).Scan(&id)
	if err != nil {
		return err
	}
	return c.Status(201).JSON(fiber.Map{"url": "/api/v1/images/" + id})
}
