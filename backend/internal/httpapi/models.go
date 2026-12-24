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
}

const warehouseSelect = `SELECT id::text, slug, name, tagline, description, address, active FROM warehouses `

type Event struct {
	ID             string     `json:"id"`
	WarehouseID    string     `json:"warehouse_id"`
	WarehouseSlug  string     `json:"warehouse_slug"`
	WarehouseName  string     `json:"warehouse_name"`
	Title          string     `json:"title"`
	Description    string     `json:"description"`
	ImageURL       string     `json:"image_url"`
	PhotoURLs      []string   `json:"photo_urls"`
	StartsAt       time.Time  `json:"starts_at"`
	EndsAt         *time.Time `json:"ends_at"`
	Status         string     `json:"status"`
	ComingCount    int        `json:"coming_count"`
	NotComingCount int        `json:"not_coming_count"`
	MyStatus       *string    `json:"my_status"`
}

// eventSelect expects $1 to be the signed-in visitor id or NULL.
const eventSelect = `SELECT e.id::text, e.warehouse_id::text, w.slug, w.name, e.title, e.description, e.image_url, e.photo_urls,
	e.starts_at, e.ends_at, e.status,
	(SELECT count(*) FROM attendance a WHERE a.event_id=e.id AND a.status='coming'),
	(SELECT count(*) FROM attendance a WHERE a.event_id=e.id AND a.status='not_coming'),
	(SELECT a.status FROM attendance a WHERE a.event_id=e.id AND a.visitor_id=$1::uuid)
	FROM opening_events e JOIN warehouses w ON w.id=e.warehouse_id `

const upcomingCondition = `e.status='published' AND w.active AND COALESCE(e.ends_at, e.starts_at) > now() - interval '12 hours'`

type Item struct {
	ID            string     `json:"id"`
	WarehouseID   string     `json:"warehouse_id"`
	WarehouseSlug string     `json:"warehouse_slug"`
	WarehouseName string     `json:"warehouse_name"`
	Name          string     `json:"name"`
	Description   string     `json:"description"`
	Category      string     `json:"category"`
	Price         *float64   `json:"price"`
	Currency      string     `json:"currency"`
	Status        string     `json:"status"`
	PhotoURLs     []string   `json:"photo_urls"`
	CreatedAt     time.Time  `json:"created_at"`
	SoldAt        *time.Time `json:"sold_at"`
}

const itemSelect = `SELECT i.id::text, i.warehouse_id::text, w.slug, w.name, i.name, i.description, i.category,
	i.price::float8, i.currency, i.status, i.photo_urls, i.created_at, i.sold_at
	FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id `

type Announcement struct {
	ID          string    `json:"id"`
	WarehouseID string    `json:"warehouse_id"`
	Title       string    `json:"title"`
	Body        string    `json:"body"`
	ImageURL    string    `json:"image_url"`
	PublishedAt time.Time `json:"published_at"`
}

const announcementSelect = `SELECT id::text, warehouse_id::text, title, body, image_url, published_at FROM announcements `

type RequestItem struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Reply struct {
	Message   string    `json:"message"`
	Price     *float64  `json:"price"`
	Currency  string    `json:"currency"`
	PhotoURL  string    `json:"photo_url"`
	UpdatedAt time.Time `json:"updated_at"`
}

type ItemRequest struct {
	ID            string       `json:"id"`
	WarehouseSlug string       `json:"warehouse_slug"`
	WarehouseName string       `json:"warehouse_name"`
	Item          *RequestItem `json:"item"`
	Description   string       `json:"description"`
	Status        string       `json:"status"`
	CreatedAt     time.Time    `json:"created_at"`
	Reply         *Reply       `json:"reply"`
	VisitorName   string       `json:"visitor_name,omitempty"`
	VisitorEmail  string       `json:"visitor_email,omitempty"`
}

const requestSelect = `SELECT r.id::text, w.slug, w.name, i.id::text, i.name, r.description, r.status, r.created_at,
	rr.message, rr.price::float8, rr.currency, rr.photo_url, rr.updated_at, v.display_name, v.email
	FROM item_requests r
	JOIN warehouses w ON w.id=r.warehouse_id
	JOIN visitors v ON v.id=r.visitor_id
	LEFT JOIN inventory_items i ON i.id=r.item_id
	LEFT JOIN request_replies rr ON rr.request_id=r.id `

func scanRequests(rows pgx.Rows, includeVisitor bool) ([]ItemRequest, error) {
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (ItemRequest, error) {
		var r ItemRequest
		var itemID, itemName, msg, cur, photo *string
		var price *float64
		var replyAt *time.Time
		err := row.Scan(&r.ID, &r.WarehouseSlug, &r.WarehouseName, &itemID, &itemName, &r.Description, &r.Status, &r.CreatedAt,
			&msg, &price, &cur, &photo, &replyAt, &r.VisitorName, &r.VisitorEmail)
		if err != nil {
			return r, err
		}
		if itemID != nil {
			r.Item = &RequestItem{ID: *itemID, Name: *itemName}
		}
		if msg != nil {
			r.Reply = &Reply{Message: *msg, Price: price, Currency: *cur, PhotoURL: *photo, UpdatedAt: *replyAt}
		}
		if !includeVisitor {
			r.VisitorName, r.VisitorEmail = "", ""
		}
		return r, nil
	})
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

func (s *Server) requestByID(ctx context.Context, id string, includeVisitor bool) (ItemRequest, error) {
	rows, err := s.db.Query(ctx, requestSelect+`WHERE r.id=$1`, id)
	if err != nil {
		return ItemRequest{}, err
	}
	list, err := scanRequests(rows, includeVisitor)
	if err != nil {
		return ItemRequest{}, err
	}
	if len(list) == 0 {
		return ItemRequest{}, fiber.NewError(404, "request not found")
	}
	return list[0], nil
}
