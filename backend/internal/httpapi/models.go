package httpapi

import (
	"context"
	"errors"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

type Warehouse struct {
	ID          string `json:"id"`
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Tagline     string `json:"tagline"`
	Description string `json:"description"`
	Address     string `json:"address"`
	Active      bool   `json:"active"`
	// NotifyRequests: the warehouse's owners get a push notification for every new general request.
	NotifyRequests bool    `json:"notify_requests"`
	Trusted        bool    `json:"trusted"`
	RatingAvg      float64 `json:"rating_avg"`
	RatingCount    int     `json:"rating_count"`
	LogoURL        string  `json:"logo_url"`
	// ShowSoldPrices: sold items keep showing their price.
	ShowSoldPrices bool `json:"show_sold_prices"`
	// AllowTasks: the main admin opened the Tasks tab for this warehouse's owner.
	AllowTasks bool `json:"allow_tasks"`
}

// warehouseCols works in SELECT ... FROM warehouses and in RETURNING of statements on warehouses.
const warehouseCols = `id::text, slug, name, tagline, description, address, active, notify_requests, trusted,
	(SELECT COALESCE(avg(r.stars), 0)::float8 FROM warehouse_ratings r WHERE r.warehouse_id=warehouses.id),
	(SELECT count(*)::int FROM warehouse_ratings r WHERE r.warehouse_id=warehouses.id), logo_url, show_sold_prices, allow_tasks`

const warehouseSelect = `SELECT ` + warehouseCols + ` FROM warehouses `

type Event struct {
	ID               string     `json:"id"`
	WarehouseID      string     `json:"warehouse_id"`
	WarehouseSlug    string     `json:"warehouse_slug"`
	WarehouseName    string     `json:"warehouse_name"`
	Title            string     `json:"title"`
	Description      string     `json:"description"`
	ImageURL         string     `json:"image_url"`
	PhotoURLs        []string   `json:"photo_urls"`
	Address          string     `json:"address"`
	Lat              *float64   `json:"lat"`
	Lng              *float64   `json:"lng"`
	StartsAt         *time.Time `json:"starts_at"`
	EndsAt           *time.Time `json:"ends_at"`
	Status           string     `json:"status"`
	QuestionsAllowed bool       `json:"questions_allowed"`
	ComingCount      int        `json:"coming_count"`
	NotComingCount   int        `json:"not_coming_count"`
	MyStatus         *string    `json:"my_status"`
	WarehouseTrusted bool       `json:"warehouse_trusted"`
	WarehouseRating  float64    `json:"warehouse_rating_avg"`
	WarehouseRatings int        `json:"warehouse_rating_count"`
	// Notice: a message (such as looking for resellers) rather than a sale.
	Notice bool `json:"notice"`
}

// eventSelect expects $1 to be the signed-in visitor id or NULL.
const eventSelect = `SELECT e.id::text, e.warehouse_id::text, w.slug, w.name, e.title, e.description, e.image_url, e.photo_urls,
	e.address, e.lat, e.lng, e.starts_at, e.ends_at, e.status, e.questions_allowed,
	(SELECT count(*) FROM attendance a WHERE a.event_id=e.id AND a.status='coming'),
	(SELECT count(*) FROM attendance a WHERE a.event_id=e.id AND a.status='not_coming'),
	(SELECT a.status FROM attendance a WHERE a.event_id=e.id AND a.visitor_id=$1::uuid), w.trusted,
	(SELECT COALESCE(avg(r.stars), 0)::float8 FROM warehouse_ratings r WHERE r.warehouse_id=w.id),
	(SELECT count(*)::int FROM warehouse_ratings r WHERE r.warehouse_id=w.id), e.notice
	FROM opening_events e JOIN warehouses w ON w.id=e.warehouse_id `

const upcomingCondition = `e.status='published' AND warehouse_open(w) AND COALESCE(e.ends_at, e.starts_at, 'infinity') > now() - interval '12 hours'`

type Item struct {
	ID               string     `json:"id"`
	WarehouseID      string     `json:"warehouse_id"`
	WarehouseSlug    string     `json:"warehouse_slug"`
	WarehouseName    string     `json:"warehouse_name"`
	Name             string     `json:"name"`
	Description      string     `json:"description"`
	Category         string     `json:"category"`
	Price            *float64   `json:"price"`
	Currency         string     `json:"currency"`
	Status           string     `json:"status"`
	PhotoURLs        []string   `json:"photo_urls"`
	CreatedAt        time.Time  `json:"created_at"`
	SoldAt           *time.Time `json:"sold_at"`
	QuestionsAllowed bool       `json:"questions_allowed"`
	FavCount         int        `json:"fav_count"`
	WarehouseTrusted bool       `json:"warehouse_trusted"`
	WarehouseRating  float64    `json:"warehouse_rating_avg"`
	WarehouseRatings int        `json:"warehouse_rating_count"`
	// SiteDiscount: percent off for visitors who show the item on the site to the seller.
	SiteDiscount int `json:"site_discount"`
	// DiscountUses: how many visitors said they used the site discount.
	DiscountUses int `json:"discount_uses"`
	// ShowSoldPrice: the warehouse shows the price once the item is sold.
	ShowSoldPrice bool `json:"show_sold_price"`
	// Approval: pending, approved or declined; only approved items are public.
	Approval      string `json:"approval"`
	DeclineReason string `json:"decline_reason,omitempty"`
	// UserItem: posted by a user without a warehouse.
	UserItem bool `json:"user_item"`
}

const itemSelect = `SELECT i.id::text, i.warehouse_id::text, w.slug, w.name, i.name, i.description, i.category,
	i.price::float8, i.currency, i.status, i.photo_urls, i.created_at, i.sold_at, i.questions_allowed,
	(SELECT count(*) FROM item_favorites f WHERE f.item_id=i.id)::int, w.trusted,
	(SELECT COALESCE(avg(r.stars), 0)::float8 FROM warehouse_ratings r WHERE r.warehouse_id=w.id),
	(SELECT count(*)::int FROM warehouse_ratings r WHERE r.warehouse_id=w.id), i.site_discount,
	(SELECT count(*)::int FROM discount_uses d WHERE d.item_id=i.id), w.show_sold_prices,
	i.approval, CASE WHEN i.reason_sent THEN i.decline_reason ELSE '' END, w.seller_id IS NOT NULL
	FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id `

type RequestItem struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Reply struct {
	WarehouseSlug string    `json:"warehouse_slug"`
	WarehouseName string    `json:"warehouse_name"`
	Message       string    `json:"message"`
	Price         *float64  `json:"price"`
	Currency      string    `json:"currency"`
	PhotoURL      string    `json:"photo_url"`
	UpdatedAt     time.Time `json:"updated_at"`
}

// ItemRequest is either a general request (no warehouse, no item) or a question about one item of one warehouse.
type ItemRequest struct {
	ID            string       `json:"id"`
	WarehouseSlug string       `json:"warehouse_slug"`
	WarehouseName string       `json:"warehouse_name"`
	Item          *RequestItem `json:"item"`
	Sale          *RequestItem `json:"sale"`
	Description   string       `json:"description"`
	Status        string       `json:"status"`
	CreatedAt     time.Time    `json:"created_at"`
	Replies       []Reply      `json:"replies"`
	VisitorName   string       `json:"visitor_name,omitempty"`
	VisitorEmail  string       `json:"visitor_email,omitempty"`
}

// A visitor profile that belongs to a staff member shows that person's name, warehouse and sign-in, not the hidden profile.
const askerJoin = `LEFT JOIN staff_accounts sa ON sa.id=v.staff_id LEFT JOIN warehouses sw ON sw.id=sa.warehouse_id`
const askerName = `CASE WHEN sa.id IS NULL THEN v.display_name ELSE sa.display_name || COALESCE(' · ' || sw.name, '') END`

const requestSelect = `SELECT r.id::text, COALESCE(w.slug, ''), COALESCE(w.name, ''), i.id::text, i.name, ev.id::text, ev.title, r.description, r.status, r.created_at,
	` + askerName + `, COALESCE(sa.username, v.email)
	FROM item_requests r
	LEFT JOIN warehouses w ON w.id=r.warehouse_id
	JOIN visitors v ON v.id=r.visitor_id ` + askerJoin + `
	LEFT JOIN inventory_items i ON i.id=r.item_id
	LEFT JOIN opening_events ev ON ev.id=r.event_id `

// requestView says who is looking: which replies they may see and whether the visitor's name and email are shown.
type requestView struct {
	replyWarehouse *string // only this warehouse's replies; nil means all replies
	visitorName    bool
	visitorEmail   bool
}

func (s *Server) loadRequests(ctx context.Context, v requestView, where string, args ...any) ([]ItemRequest, error) {
	rows, err := s.db.Query(ctx, requestSelect+where, args...)
	if err != nil {
		return nil, err
	}
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (ItemRequest, error) {
		var r ItemRequest
		var itemID, itemName, saleID, saleTitle *string
		err := row.Scan(&r.ID, &r.WarehouseSlug, &r.WarehouseName, &itemID, &itemName, &saleID, &saleTitle, &r.Description, &r.Status, &r.CreatedAt,
			&r.VisitorName, &r.VisitorEmail)
		if itemID != nil {
			r.Item = &RequestItem{ID: *itemID, Name: *itemName}
		}
		if saleID != nil {
			r.Sale = &RequestItem{ID: *saleID, Name: *saleTitle}
		}
		if !v.visitorName {
			r.VisitorName = ""
		}
		if !v.visitorEmail {
			r.VisitorEmail = ""
		}
		r.Replies = []Reply{}
		return r, err
	})
	if err != nil || len(list) == 0 {
		return list, err
	}
	ids := make([]string, len(list))
	at := make(map[string]int, len(list))
	for i := range list {
		ids[i] = list[i].ID
		at[list[i].ID] = i
	}
	rrows, err := s.db.Query(ctx, `SELECT rr.request_id::text, w.slug, w.name, rr.message, rr.price::float8, rr.currency, rr.photo_url, rr.updated_at
		FROM request_replies rr JOIN warehouses w ON w.id=rr.warehouse_id
		WHERE rr.request_id = ANY($1::uuid[]) AND ($2::uuid IS NULL OR rr.warehouse_id=$2::uuid) ORDER BY rr.created_at`, ids, v.replyWarehouse)
	if err != nil {
		return nil, err
	}
	defer rrows.Close()
	for rrows.Next() {
		var id string
		var rp Reply
		if err = rrows.Scan(&id, &rp.WarehouseSlug, &rp.WarehouseName, &rp.Message, &rp.Price, &rp.Currency, &rp.PhotoURL, &rp.UpdatedAt); err != nil {
			return nil, err
		}
		list[at[id]].Replies = append(list[at[id]].Replies, rp)
	}
	return list, rrows.Err()
}

func (s *Server) requestByID(ctx context.Context, v requestView, id string) (ItemRequest, error) {
	list, err := s.loadRequests(ctx, v, `WHERE r.id=$1`, id)
	if err != nil {
		return ItemRequest{}, err
	}
	if len(list) == 0 {
		return ItemRequest{}, fiber.NewError(404, "request not found")
	}
	return list[0], nil
}

// one runs a single-row query through a collector and turns "no rows" into a 404 with msg.
func one[T any](ctx context.Context, s *Server, msg string, fn pgx.RowToFunc[T], sql string, args ...any) (T, error) {
	rows, err := s.db.Query(ctx, sql, args...)
	if err != nil {
		var zero T
		return zero, err
	}
	v, err := pgx.CollectExactlyOneRow(rows, fn)
	if errors.Is(err, pgx.ErrNoRows) {
		return v, fiber.NewError(404, msg)
	}
	return v, err
}

func many[T any](ctx context.Context, s *Server, fn pgx.RowToFunc[T], sql string, args ...any) ([]T, error) {
	rows, err := s.db.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, fn)
}
