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
		(SELECT count(*) FROM opening_events WHERE warehouse_id=$1 AND status='published' AND COALESCE(ends_at, starts_at, 'infinity') > now()),
		(SELECT count(*) FROM inventory_items WHERE warehouse_id=$1 AND status='available'),
		(SELECT count(*) FROM inventory_items WHERE warehouse_id=$1 AND status='sold'),
		-- Open requests this warehouse has not answered yet: general ones and questions about its items.
		(SELECT count(*) FROM item_requests r WHERE (r.warehouse_id=$1 OR r.warehouse_id IS NULL) AND r.status<>'closed'
			AND NOT EXISTS (SELECT 1 FROM request_replies rr WHERE rr.request_id=r.id AND rr.warehouse_id=$1))`, wid).
		Scan(&stats.UpcomingEvents, &stats.AvailableItems, &stats.SoldItems, &stats.PendingRequests)
	if err != nil {
		return err
	}
	// Sales by month (Israel time), last 12 months that had sales, newest first.
	type monthSales struct {
		Month string  `json:"month"`
		Count int     `json:"count"`
		Total float64 `json:"total"`
	}
	rows, err := s.db.Query(c.UserContext(), `SELECT to_char(date_trunc('month', sold_at AT TIME ZONE 'Asia/Jerusalem'), 'YYYY-MM'),
		count(*)::int, COALESCE(sum(price), 0)::float8
		FROM inventory_items WHERE warehouse_id=$1 AND status='sold' AND sold_at IS NOT NULL
		GROUP BY 1 ORDER BY 1 DESC LIMIT 12`, wid)
	if err != nil {
		return err
	}
	monthly, err := pgx.CollectRows(rows, pgx.RowToStructByPos[monthSales])
	if err != nil {
		return err
	}
	return c.JSON(fiber.Map{"monthly_sales": monthly, "id": w.ID, "slug": w.Slug, "name": w.Name, "tagline": w.Tagline, "description": w.Description,
		"address": w.Address, "active": w.Active, "logo_url": w.LogoURL, "show_sold_prices": w.ShowSoldPrices, "allow_tasks": w.AllowTasks, "stats": stats})
}

type warehouseInput struct {
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Tagline     string `json:"tagline"`
	Description string `json:"description"`
	Address     string `json:"address"`
	// LogoURL: nil keeps the current logo; "" removes it.
	LogoURL *string `json:"logo_url"`
	// ShowSoldPrices: nil keeps the current setting.
	ShowSoldPrices *bool `json:"show_sold_prices"`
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
	if in.LogoURL != nil && *in.LogoURL != "" {
		logo, err := s.imageURL("logo_url", *in.LogoURL)
		if err != nil {
			return err
		}
		in.LogoURL = &logo
	}
	w, err := one(c.UserContext(), s, "warehouse not found", pgx.RowToStructByPos[Warehouse],
		`UPDATE warehouses SET name=$2, tagline=$3, description=$4, address=$5, logo_url=COALESCE($6, logo_url), show_sold_prices=COALESCE($7, show_sold_prices) WHERE id=$1 RETURNING `+warehouseCols,
		scopedWarehouse(c), in.Name, in.Tagline, in.Description, in.Address, in.LogoURL, in.ShowSoldPrices)
	if err != nil {
		return err
	}
	return c.JSON(w)
}

// ---- openings ----

type eventInput struct {
	Title            string   `json:"title"`
	Description      string   `json:"description"`
	ImageURL         string   `json:"image_url"`
	PhotoURLs        []string `json:"photo_urls"`
	Address          string   `json:"address"`
	Lat              *float64 `json:"lat"`
	Lng              *float64 `json:"lng"`
	StartsAt         string   `json:"starts_at"`
	EndsAt           string   `json:"ends_at"`
	Status           string   `json:"status"`
	QuestionsAllowed *bool    `json:"questions_allowed"`
	Notice           bool     `json:"notice"`
	starts           *time.Time
	ends             *time.Time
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
	if in.Address, err = optionalText("address", in.Address, 200); err != nil {
		return err
	}
	if (in.Lat == nil) != (in.Lng == nil) || (in.Lat != nil && (*in.Lat < -90 || *in.Lat > 90 || *in.Lng < -180 || *in.Lng > 180)) {
		return badRequest("the map position is not valid")
	}
	if in.starts, err = parseTime("starts_at", in.StartsAt, false); err != nil {
		return err
	}
	if in.ends, err = parseTime("ends_at", in.EndsAt, false); err != nil {
		return err
	}
	if in.ends != nil && in.starts == nil {
		return badRequest("set a start time before an end time")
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
	if len(urls) > maxPhotos {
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
	if err := s.requireSales(c); err != nil {
		return err
	}
	if err := s.checkPhotos(c, len(in.PhotoURLs)); err != nil {
		return err
	}
	if err := s.requireDates(c, in.starts); err != nil {
		return err
	}
	if err := s.checkLimits(c, true, true, in.Status == "published" && saleNotOver(in.starts, in.ends)); err != nil {
		return err
	}
	wid := scopedWarehouse(c)
	var id string
	err := s.db.QueryRow(c.UserContext(), `INSERT INTO opening_events(warehouse_id, title, description, image_url, starts_at, ends_at, status, photo_urls, address, lat, lng, questions_allowed, notice)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id::text`, wid, in.Title, in.Description, in.ImageURL, in.starts, in.ends, in.Status, in.PhotoURLs, in.Address, in.Lat, in.Lng, allowed(in.QuestionsAllowed), in.Notice).Scan(&id)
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
	if err := s.checkPhotos(c, len(in.PhotoURLs)); err != nil {
		return err
	}
	if err := s.requireDates(c, in.starts); err != nil {
		return err
	}
	wid, id := scopedWarehouse(c), c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "opening not found")
	}
	// Items only: a sale already published can still be edited, but no other one goes public.
	if in.Status == "published" {
		var published bool
		err := s.db.QueryRow(c.UserContext(), `SELECT status='published' FROM opening_events WHERE id=$1 AND warehouse_id=$2`, id, wid).Scan(&published)
		if err == pgx.ErrNoRows {
			return fiber.NewError(404, "opening not found")
		}
		if err != nil {
			return err
		}
		if !published {
			if err := s.requireSales(c); err != nil {
				return err
			}
		}
	}
	if in.Status == "published" && saleNotOver(in.starts, in.ends) {
		var activeNow bool
		err := s.db.QueryRow(c.UserContext(), `SELECT `+activeSaleCond+` FROM opening_events WHERE id=$1 AND warehouse_id=$2`, id, wid).Scan(&activeNow)
		if err == pgx.ErrNoRows {
			return fiber.NewError(404, "opening not found")
		}
		if err != nil {
			return err
		}
		if err := s.checkLimits(c, true, false, !activeNow); err != nil {
			return err
		}
	}
	var wasPublished bool
	err := s.db.QueryRow(c.UserContext(), `UPDATE opening_events e SET title=$3, description=$4, image_url=$5, starts_at=$6, ends_at=$7, status=$8, photo_urls=$9, address=$10, lat=$11, lng=$12, questions_allowed=$13, notice=$14, updated_at=now()
		FROM (SELECT status FROM opening_events WHERE id=$1 AND warehouse_id=$2 FOR UPDATE) old
		WHERE e.id=$1 AND e.warehouse_id=$2 RETURNING old.status='published'`,
		id, wid, in.Title, in.Description, in.ImageURL, in.starts, in.ends, in.Status, in.PhotoURLs, in.Address, in.Lat, in.Lng, allowed(in.QuestionsAllowed), in.Notice).Scan(&wasPublished)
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
	if (ev.StartsAt != nil && ev.StartsAt.Before(time.Now())) || !s.notifyOn(ctx, "new_sale") {
		return
	}
	ids, err := s.warehouseFollowers(ctx, ev.WarehouseID)
	if err == nil {
		en, he := ev.Title, ev.Title
		if ev.StartsAt != nil {
			at := ev.StartsAt.In(israelTime)
			en, he = ev.Title+" — "+at.Format("Mon 2 Jan, 15:04"), ev.Title+" — "+at.Format("02.01 בשעה 15:04")
		}
		err = s.enqueue(ctx, "new_sale", ids, pushPayload{URL: "/#/w/" + ev.WarehouseSlug, Text: map[string]pushText{
			"en": {Title: ev.WarehouseName + ": new opening day", Body: en},
			"he": {Title: ev.WarehouseName + ": יום פתיחה חדש", Body: he},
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
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[attendee], `SELECT `+askerName+`, COALESCE(sa.username, v.email), a.status, a.updated_at
		FROM attendance a JOIN visitors v ON v.id=a.visitor_id `+askerJoin+` WHERE a.event_id=$1 ORDER BY a.status, lower(v.display_name)`, id)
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
	Name             string   `json:"name"`
	Description      string   `json:"description"`
	Category         string   `json:"category"`
	Price            *float64 `json:"price"`
	Currency         string   `json:"currency"`
	Status           string   `json:"status"`
	PhotoURLs        []string `json:"photo_urls"`
	QuestionsAllowed *bool    `json:"questions_allowed"`
	SiteDiscount     int      `json:"site_discount"`
}

// allowed: questions are on unless the owner turned them off.
func allowed(b *bool) bool { return b == nil || *b }

func (s *Server) validateItem(ctx context.Context, in *itemInput) error {
	var err error
	if in.Name, err = requiredText("name", in.Name, 120); err != nil {
		return err
	}
	if in.Description, err = optionalText("description", in.Description, 4000); err != nil {
		return err
	}
	if in.Category == "" {
		in.Category = noCategory
	}
	if err = s.checkCategory(ctx, in.Category); err != nil {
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
	if in.SiteDiscount < 0 || in.SiteDiscount > 90 {
		return badRequest("the site discount must be from 0 to 90 percent")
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
	if err := s.validateItem(c.UserContext(), &in); err != nil {
		return err
	}
	if err := s.checkPhotos(c, len(in.PhotoURLs)); err != nil {
		return err
	}
	if err := s.requireItems(c); err != nil {
		return err
	}
	if err := s.checkLimits(c, false, true, in.Status == "available"); err != nil {
		return err
	}
	wid := scopedWarehouse(c)
	var id string
	approval := "approved"
	if currentStaff(c).Seller {
		approval = "pending"
	}
	err := s.db.QueryRow(c.UserContext(), `INSERT INTO inventory_items(warehouse_id, name, description, category, price, currency, status, photo_urls, sold_at, questions_allowed, site_discount, approval)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $7='sold' THEN now() END, $9, $10, $11) RETURNING id::text`,
		wid, in.Name, in.Description, in.Category, in.Price, in.Currency, in.Status, in.PhotoURLs, allowed(in.QuestionsAllowed), in.SiteDiscount, approval).Scan(&id)
	if err != nil {
		return err
	}
	item, err := s.itemByID(c.UserContext(), wid, id)
	if err != nil {
		return err
	}
	if item.Approval == "pending" {
		s.notifyPendingItem(c.UserContext(), item)
	} else {
		s.notifyNewItem(c.UserContext(), item)
	}
	return c.Status(201).JSON(item)
}

func (s *Server) updateItem(c *fiber.Ctx) error {
	var in itemInput
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := s.validateItem(c.UserContext(), &in); err != nil {
		return err
	}
	if err := s.checkPhotos(c, len(in.PhotoURLs)); err != nil {
		return err
	}
	wid, id := scopedWarehouse(c), c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "item not found")
	}
	if err := s.itemBecomesActive(c, wid, id, in.Status); err != nil {
		return err
	}
	var was string
	if err := s.db.QueryRow(c.UserContext(), `SELECT COALESCE((SELECT approval FROM inventory_items WHERE id=$1 AND warehouse_id=$2), '')`, id, wid).Scan(&was); err != nil {
		return err
	}
	// A user who changes what was approved (name, description, photos) sends the item back to be approved.
	tag, err := s.db.Exec(c.UserContext(), `UPDATE inventory_items SET name=$3, description=$4, category=$5, price=$6, currency=$7, status=$8,
		photo_urls=$9, sold_at=CASE WHEN $8='sold' THEN COALESCE(sold_at, now()) END, questions_allowed=$10, site_discount=$11, updated_at=now(),
		approval=CASE WHEN $12 AND (name, description, photo_urls) IS DISTINCT FROM ($3::text, $4::text, $9::text[]) THEN 'pending' ELSE approval END
		WHERE id=$1 AND warehouse_id=$2`,
		id, wid, in.Name, in.Description, in.Category, in.Price, in.Currency, in.Status, in.PhotoURLs, allowed(in.QuestionsAllowed), in.SiteDiscount, currentStaff(c).Seller)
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
	if item.Approval == "pending" && was != "pending" {
		s.notifyPendingItem(c.UserContext(), item)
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
	if err := s.itemBecomesActive(c, wid, id, in.Status); err != nil {
		return err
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

// ---- requests ----

// ---- images ----

var allowedImageTypes = map[string]bool{"image/jpeg": true, "image/png": true, "image/webp": true, "image/gif": true}

func (s *Server) uploadImage(c *fiber.Ctx) error {
	url, err := s.storeImage(c, currentStaff(c).ID)
	if err != nil {
		return err
	}
	return c.Status(201).JSON(fiber.Map{"url": url})
}

// storeImage saves the uploaded "file" form field and returns its relative URL.
func (s *Server) storeImage(c *fiber.Ctx, uploader string) (string, error) {
	fh, err := c.FormFile("file")
	if err != nil {
		return "", badRequest("choose a photo to upload")
	}
	if fh.Size > maxImageBytes {
		return "", badRequest("the photo is too large (maximum 5 MB)")
	}
	f, err := fh.Open()
	if err != nil {
		return "", err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxImageBytes+1))
	if err != nil {
		return "", err
	}
	if len(data) > maxImageBytes {
		return "", badRequest("the photo is too large (maximum 5 MB)")
	}
	contentType := http.DetectContentType(data)
	if !allowedImageTypes[contentType] {
		return "", badRequest("only JPEG, PNG, WebP or GIF photos can be uploaded")
	}
	var id string
	err = s.db.QueryRow(c.UserContext(), `INSERT INTO images(content_type, data, uploaded_by) VALUES($1,$2,$3) RETURNING id::text`,
		contentType, data, uploader).Scan(&id)
	if err != nil {
		return "", err
	}
	return "/api/v1/images/" + id, nil
}
