package httpapi

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/SherClockHolmes/webpush-go"
	"github.com/barbizon/warehouse/backend/internal/config"
	"github.com/gofiber/fiber/v2"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	_ "github.com/jackc/pgx/v5/stdlib"
	"golang.org/x/crypto/bcrypt"
)

type Server struct {
	db  *sql.DB
	cfg config.Config
}
type claims struct {
	Role   string `json:"role"`
	UserID string `json:"uid"`
	jwt.RegisteredClaims
}

func New(cfg config.Config) (*fiber.App, error) {
	db, err := sql.Open("pgx", cfg.DatabaseURL)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(12)
	db.SetMaxIdleConns(4)
	db.SetConnMaxLifetime(30 * time.Minute)
	if err = db.Ping(); err != nil {
		return nil, fmt.Errorf("database connection: %w", err)
	}
	migration, err := os.ReadFile("migrations/001_initial_schema.sql")
	if err != nil {
		return nil, fmt.Errorf("read migration (run service from backend directory): %w", err)
	}
	for _, statement := range strings.Split(string(migration), ";") {
		statement = strings.TrimSpace(statement)
		if statement == "" {
			continue
		}
		if _, err = db.Exec(statement); err != nil {
			return nil, fmt.Errorf("apply schema: %w", err)
		}
	}
	s := &Server{db: db, cfg: cfg}
	if cfg.VAPIDPublicKey != "" && cfg.VAPIDPrivateKey != "" {
		go s.notificationWorker()
	}
	if cfg.AdminPassword != "" {
		if err = s.ensureAdmin(); err != nil {
			return nil, err
		}
	}
	app := fiber.New(fiber.Config{AppName: "Warehouse API", ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second, BodyLimit: 12 * 1024 * 1024})
	app.Use(func(c *fiber.Ctx) error {
		c.Set("X-Content-Type-Options", "nosniff")
		c.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		return c.Next()
	})
	app.Use(func(c *fiber.Ctx) error {
		origin := c.Get("Origin")
		if origin != "" && (origin == cfg.CORSOrigins || cfg.CORSOrigins == "*") {
			c.Set("Access-Control-Allow-Origin", origin)
			c.Set("Vary", "Origin")
			c.Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			c.Set("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS")
		}
		return c.Next()
	})
	app.Options("/*", func(c *fiber.Ctx) error { return c.SendStatus(204) })
	app.Get("/health", func(c *fiber.Ctx) error { return c.JSON(fiber.Map{"status": "ok", "service": "warehouse-api"}) })
	api := app.Group("/api/v1")
	api.Post("/auth/register", s.register)
	api.Post("/auth/login", s.login)
	api.Get("/auth/me", s.auth(), s.me)
	api.Get("/events", s.listEvents)
	api.Get("/inventory", s.listInventory)
	api.Get("/announcements", s.listAnnouncements)
	api.Post("/attendance", s.auth(), s.attend)
	api.Get("/requests/mine", s.auth(), s.myRequests)
	api.Post("/requests", s.auth(), s.createRequest)
	api.Post("/push/subscribe", s.auth(), s.subscribePush)
	admin := api.Group("/admin", s.auth(), s.requireAdmin())
	admin.Get("/dashboard", s.dashboard)
	admin.Post("/events", s.createEvent)
	admin.Patch("/events/:id", s.updateEvent)
	admin.Delete("/events/:id", s.deleteEvent)
	admin.Get("/events/:id/attendance", s.eventAttendance)
	admin.Post("/inventory", s.createItem)
	admin.Patch("/inventory/:id", s.updateItem)
	admin.Delete("/inventory/:id", s.deleteItem)
	admin.Post("/announcements", s.createAnnouncement)
	admin.Delete("/announcements/:id", s.deleteAnnouncement)
	admin.Get("/requests", s.listRequests)
	admin.Post("/requests/:id/reply", s.replyRequest)
	admin.Patch("/requests/:id/close", s.closeRequest)
	return app, nil
}
func (s *Server) ensureAdmin() error {
	var n int
	e := s.db.QueryRow("SELECT count(*) FROM owner_credentials WHERE username=$1", s.cfg.AdminUsername).Scan(&n)
	if e != nil {
		return e
	}
	if n > 0 {
		return nil
	}
	h, e := bcrypt.GenerateFromPassword([]byte(s.cfg.AdminPassword), bcrypt.DefaultCost)
	if e != nil {
		return e
	}
	_, e = s.db.Exec("INSERT INTO owner_credentials(id,username,password_hash) VALUES($1,$2,$3)", uuid.New(), s.cfg.AdminUsername, string(h))
	return e
}
func (s *Server) token(role, id string) (string, error) {
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims{Role: role, UserID: id, RegisteredClaims: jwt.RegisteredClaims{ExpiresAt: jwt.NewNumericDate(time.Now().Add(14 * 24 * time.Hour)), IssuedAt: jwt.NewNumericDate(time.Now())}}).SignedString([]byte(s.cfg.SessionSecret))
}
func (s *Server) auth() fiber.Handler {
	return func(c *fiber.Ctx) error {
		raw := strings.TrimPrefix(c.Get("Authorization"), "Bearer ")
		if raw == c.Get("Authorization") || raw == "" {
			return c.Status(401).JSON(fiber.Map{"error": "authentication required"})
		}
		t, e := jwt.ParseWithClaims(raw, &claims{}, func(t *jwt.Token) (any, error) { return []byte(s.cfg.SessionSecret), nil })
		if e != nil || !t.Valid {
			return c.Status(401).JSON(fiber.Map{"error": "invalid or expired session"})
		}
		cl := t.Claims.(*claims)
		c.Locals("role", cl.Role)
		c.Locals("uid", cl.UserID)
		return c.Next()
	}
}
func (s *Server) requireAdmin() fiber.Handler {
	return func(c *fiber.Ctx) error {
		if c.Locals("role") != "admin" {
			return c.SendStatus(403)
		}
		return c.Next()
	}
}
func body(c *fiber.Ctx, v any) error {
	if e := json.Unmarshal(c.Body(), v); e != nil {
		return fiber.NewError(400, "invalid JSON body")
	}
	return nil
}
func (s *Server) register(c *fiber.Ctx) error {
	var in struct{ Email, Name, Password string }
	if e := body(c, &in); e != nil {
		return e
	}
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	if !strings.Contains(in.Email, "@") || len(in.Password) < 8 || strings.TrimSpace(in.Name) == "" {
		return fiber.NewError(400, "name, valid email and password (at least 8 characters) are required")
	}
	h, e := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if e != nil {
		return e
	}
	id := uuid.NewString()
	_, e = s.db.Exec("INSERT INTO visitors(id,email,display_name,password_hash) VALUES($1,$2,$3,$4)", id, in.Email, strings.TrimSpace(in.Name), string(h))
	if e != nil {
		return fiber.NewError(409, "email is already registered")
	}
	tok, e := s.token("visitor", id)
	if e != nil {
		return e
	}
	return c.Status(201).JSON(fiber.Map{"token": tok, "user": fiber.Map{"id": id, "email": in.Email, "name": in.Name, "role": "visitor"}})
}
func (s *Server) login(c *fiber.Ctx) error {
	var in struct{ Email, Username, Password string }
	if e := body(c, &in); e != nil {
		return e
	}
	var id, hash, name string
	var role string
	if in.Username != "" {
		role = "admin"
		e := s.db.QueryRow("SELECT id::text,password_hash,username FROM owner_credentials WHERE username=$1", in.Username).Scan(&id, &hash, &name)
		if e != nil {
			return fiber.NewError(401, "invalid username or password")
		}
	} else {
		role = "visitor"
		e := s.db.QueryRow("SELECT id::text,password_hash,display_name FROM visitors WHERE email=$1", strings.ToLower(in.Email)).Scan(&id, &hash, &name)
		if e != nil {
			return fiber.NewError(401, "invalid email or password")
		}
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(in.Password)) != nil {
		return fiber.NewError(401, "invalid username or password")
	}
	tok, e := s.token(role, id)
	if e != nil {
		return e
	}
	return c.JSON(fiber.Map{"token": tok, "user": fiber.Map{"id": id, "name": name, "role": role}})
}
func (s *Server) me(c *fiber.Ctx) error {
	if c.Locals("role") == "admin" {
		return c.JSON(fiber.Map{"id": c.Locals("uid"), "role": "admin"})
	}
	var email, name string
	e := s.db.QueryRow("SELECT email,display_name FROM visitors WHERE id=$1", c.Locals("uid")).Scan(&email, &name)
	if e != nil {
		return e
	}
	return c.JSON(fiber.Map{"id": c.Locals("uid"), "email": email, "name": name, "role": "visitor"})
}
func (s *Server) listEvents(c *fiber.Ctx) error {
	rows, e := s.db.Query(`SELECT e.id,e.title,e.description,e.image_url,e.starts_at,e.ends_at,e.status, count(a.id) FILTER(WHERE a.status='coming') FROM opening_events e LEFT JOIN attendance a ON a.event_id=e.id WHERE e.status='published' GROUP BY e.id ORDER BY e.starts_at`)
	if e != nil {
		return e
	}
	defer rows.Close()
	out := []fiber.Map{}
	for rows.Next() {
		var id, title, desc, image, status string
		var start time.Time
		var end sql.NullTime
		var n int
		if e = rows.Scan(&id, &title, &desc, &image, &start, &end, &status, &n); e != nil {
			return e
		}
		out = append(out, fiber.Map{"id": id, "title": title, "description": desc, "image_url": image, "starts_at": start, "ends_at": end, "status": status, "coming_count": n})
	}
	return c.JSON(out)
}
func (s *Server) listInventory(c *fiber.Ctx) error {
	rows, e := s.db.Query(`SELECT id::text,name,description,image_url,category,price,currency,status FROM inventory_items WHERE status='available' ORDER BY created_at DESC`)
	if e != nil {
		return e
	}
	defer rows.Close()
	return rowsJSON(rows, []string{"id", "name", "description", "image_url", "category", "price", "currency", "status"}, c)
}
func (s *Server) listAnnouncements(c *fiber.Ctx) error {
	rows, e := s.db.Query(`SELECT id::text,title,body,image_url,published_at FROM announcements WHERE published_at IS NOT NULL ORDER BY published_at DESC`)
	if e != nil {
		return e
	}
	defer rows.Close()
	return rowsJSON(rows, []string{"id", "title", "body", "image_url", "published_at"}, c)
}
func rowsJSON(rows *sql.Rows, cols []string, c *fiber.Ctx) error {
	out := []map[string]any{}
	for rows.Next() {
		vals := make([]any, len(cols))
		ptr := make([]any, len(cols))
		for i := range vals {
			ptr[i] = &vals[i]
		}
		if e := rows.Scan(ptr...); e != nil {
			return e
		}
		m := map[string]any{}
		for i, k := range cols {
			if b, ok := vals[i].([]byte); ok {
				m[k] = string(b)
			} else {
				m[k] = vals[i]
			}
		}
		out = append(out, m)
	}
	return c.JSON(out)
}
func (s *Server) attend(c *fiber.Ctx) error {
	var in struct {
		EventID string `json:"event_id"`
		Status  string `json:"status"`
	}
	if e := body(c, &in); e != nil {
		return e
	}
	if in.Status != "coming" && in.Status != "not_coming" {
		return fiber.NewError(400, "status must be coming or not_coming")
	}
	_, e := s.db.Exec(`INSERT INTO attendance(id,event_id,visitor_id,status) VALUES($1,$2,$3,$4) ON CONFLICT(event_id,visitor_id) DO UPDATE SET status=EXCLUDED.status,updated_at=now()`, uuid.New(), in.EventID, c.Locals("uid"), in.Status)
	if e != nil {
		return fiber.NewError(400, "could not save attendance")
	}
	return c.JSON(fiber.Map{"status": in.Status})
}
func (s *Server) createRequest(c *fiber.Ctx) error {
	var in struct{ Description string }
	if e := body(c, &in); e != nil {
		return e
	}
	if strings.TrimSpace(in.Description) == "" || len(in.Description) > 3000 {
		return fiber.NewError(400, "description is required (max 3000 characters)")
	}
	id := uuid.New()
	_, e := s.db.Exec("INSERT INTO item_requests(id,visitor_id,description) VALUES($1,$2,$3)", id, c.Locals("uid"), in.Description)
	if e != nil {
		return e
	}
	return c.Status(201).JSON(fiber.Map{"id": id, "status": "pending"})
}
func (s *Server) myRequests(c *fiber.Ctx) error {
	rows, e := s.db.Query(`SELECT r.id::text,r.description,r.status,r.created_at,p.message,p.price,p.currency,p.photo_url FROM item_requests r LEFT JOIN request_responses p ON p.request_id=r.id WHERE r.visitor_id=$1 ORDER BY r.created_at DESC`, c.Locals("uid"))
	if e != nil {
		return e
	}
	defer rows.Close()
	out := []fiber.Map{}
	for rows.Next() {
		var id, d, st string
		var at time.Time
		var msg, cur, url sql.NullString
		var price sql.NullFloat64
		if e = rows.Scan(&id, &d, &st, &at, &msg, &price, &cur, &url); e != nil {
			return e
		}
		var message, currency, photoURL any
		if msg.Valid {
			message = msg.String
		}
		if cur.Valid {
			currency = cur.String
		}
		if url.Valid {
			photoURL = url.String
		}
		var replyPrice any
		if price.Valid {
			replyPrice = price.Float64
		}
		out = append(out, fiber.Map{"id": id, "description": d, "status": st, "created_at": at, "reply": fiber.Map{"message": message, "price": replyPrice, "currency": currency, "photo_url": photoURL}})
	}
	return c.JSON(out)
}
func (s *Server) subscribePush(c *fiber.Ctx) error {
	var in struct{ Endpoint, P256dh, Auth string }
	if e := body(c, &in); e != nil {
		return e
	}
	if in.Endpoint == "" || in.P256dh == "" || in.Auth == "" {
		return fiber.NewError(400, "invalid push subscription")
	}
	_, e := s.db.Exec(`INSERT INTO notification_subscriptions(id,visitor_id,endpoint,p256dh,auth_secret) VALUES($1,$2,$3,$4,$5) ON CONFLICT(endpoint) DO UPDATE SET visitor_id=EXCLUDED.visitor_id,p256dh=EXCLUDED.p256dh,auth_secret=EXCLUDED.auth_secret`, uuid.New(), c.Locals("uid"), in.Endpoint, in.P256dh, in.Auth)
	if e != nil {
		return e
	}
	return c.SendStatus(204)
}
func (s *Server) dashboard(c *fiber.Ctx) error {
	var events, items, requests int
	s.db.QueryRow("SELECT count(*) FROM opening_events WHERE status='published'").Scan(&events)
	s.db.QueryRow("SELECT count(*) FROM inventory_items WHERE status='available'").Scan(&items)
	s.db.QueryRow("SELECT count(*) FROM item_requests WHERE status='pending'").Scan(&requests)
	return c.JSON(fiber.Map{"published_events": events, "available_items": items, "pending_requests": requests})
}
func (s *Server) createEvent(c *fiber.Ctx) error {
	var in struct {
		Title       string `json:"title"`
		Description string `json:"description"`
		ImageURL    string `json:"image_url"`
		StartsAt    string `json:"starts_at"`
		EndsAt      string `json:"ends_at"`
		Status      string `json:"status"`
	}
	if e := body(c, &in); e != nil {
		return e
	}
	if in.Title == "" || in.StartsAt == "" {
		return fiber.NewError(400, "title and starts_at are required")
	}
	if in.Status == "" {
		in.Status = "draft"
	}
	if in.Status != "draft" && in.Status != "published" && in.Status != "cancelled" {
		return fiber.NewError(400, "invalid status")
	}
	id := uuid.New()
	_, e := s.db.Exec(`INSERT INTO opening_events(id,title,description,image_url,starts_at,ends_at,status) VALUES($1,$2,$3,$4,$5,NULLIF($6,'')::timestamptz,$7)`, id, in.Title, in.Description, in.ImageURL, in.StartsAt, in.EndsAt, in.Status)
	if e != nil {
		return fiber.NewError(400, "invalid event data")
	}
	if in.Status == "published" {
		rows, _ := s.db.Query(`SELECT DISTINCT visitor_id::text FROM notification_subscriptions`)
		if rows != nil {
			ids := []string{}
			for rows.Next() {
				var visitor string
				if rows.Scan(&visitor) == nil {
					ids = append(ids, visitor)
				}
			}
			rows.Close()
			for _, visitor := range ids {
				_, _ = s.db.Exec(`INSERT INTO notification_jobs(id,visitor_id,event_type,payload) VALUES($1,$2,'opening_event',jsonb_build_object('event_id',$3,'title',$4))`, uuid.New(), visitor, id, in.Title)
			}
		}
	}
	return c.Status(201).JSON(fiber.Map{"id": id})
}
func (s *Server) updateEvent(c *fiber.Ctx) error {
	var in struct {
		Title       string `json:"title"`
		Description string `json:"description"`
		ImageURL    string `json:"image_url"`
		StartsAt    string `json:"starts_at"`
		EndsAt      string `json:"ends_at"`
		Status      string `json:"status"`
	}
	if e := body(c, &in); e != nil {
		return e
	}
	_, e := s.db.Exec(`UPDATE opening_events SET title=COALESCE(NULLIF($2,''),title),description=$3,image_url=$4,starts_at=COALESCE(NULLIF($5,'')::timestamptz,starts_at),ends_at=NULLIF($6,'')::timestamptz,status=COALESCE(NULLIF($7,''),status),updated_at=now() WHERE id=$1`, c.Params("id"), in.Title, in.Description, in.ImageURL, in.StartsAt, in.EndsAt, in.Status)
	if e != nil {
		return e
	}
	return c.SendStatus(204)
}
func (s *Server) deleteEvent(c *fiber.Ctx) error {
	_, e := s.db.Exec("DELETE FROM opening_events WHERE id=$1", c.Params("id"))
	if e != nil {
		return e
	}
	return c.SendStatus(204)
}
func (s *Server) eventAttendance(c *fiber.Ctx) error {
	rows, e := s.db.Query(`SELECT v.display_name,v.email,a.status,a.updated_at FROM attendance a JOIN visitors v ON v.id=a.visitor_id WHERE a.event_id=$1 ORDER BY a.updated_at DESC`, c.Params("id"))
	if e != nil {
		return e
	}
	defer rows.Close()
	return rowsJSON(rows, []string{"name", "email", "status", "updated_at"}, c)
}
func (s *Server) createItem(c *fiber.Ctx) error {
	var in struct {
		Name        string   `json:"name"`
		Description string   `json:"description"`
		ImageURL    string   `json:"image_url"`
		Category    string   `json:"category"`
		Currency    string   `json:"currency"`
		Status      string   `json:"status"`
		Price       *float64 `json:"price"`
	}
	if e := body(c, &in); e != nil {
		return e
	}
	if in.Name == "" || in.Category == "" {
		return fiber.NewError(400, "name and category are required")
	}
	if in.Currency == "" {
		in.Currency = "ILS"
	}
	if in.Status == "" {
		in.Status = "available"
	}
	id := uuid.New()
	_, e := s.db.Exec(`INSERT INTO inventory_items(id,name,description,image_url,category,price,currency,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, id, in.Name, in.Description, in.ImageURL, in.Category, in.Price, in.Currency, in.Status)
	if e != nil {
		return fiber.NewError(400, "invalid item data")
	}
	return c.Status(201).JSON(fiber.Map{"id": id})
}
func (s *Server) updateItem(c *fiber.Ctx) error {
	var in struct {
		Name        string   `json:"name"`
		Description string   `json:"description"`
		ImageURL    string   `json:"image_url"`
		Category    string   `json:"category"`
		Currency    string   `json:"currency"`
		Status      string   `json:"status"`
		Price       *float64 `json:"price"`
	}
	if e := body(c, &in); e != nil {
		return e
	}
	_, e := s.db.Exec(`UPDATE inventory_items SET name=COALESCE(NULLIF($2,''),name),description=$3,image_url=$4,category=COALESCE(NULLIF($5,''),category),price=$6,currency=COALESCE(NULLIF($7,''),currency),status=COALESCE(NULLIF($8,''),status),updated_at=now() WHERE id=$1`, c.Params("id"), in.Name, in.Description, in.ImageURL, in.Category, in.Price, in.Currency, in.Status)
	if e != nil {
		return e
	}
	return c.SendStatus(204)
}
func (s *Server) deleteItem(c *fiber.Ctx) error {
	_, e := s.db.Exec("DELETE FROM inventory_items WHERE id=$1", c.Params("id"))
	if e != nil {
		return e
	}
	return c.SendStatus(204)
}
func (s *Server) createAnnouncement(c *fiber.Ctx) error {
	var in struct {
		Title    string `json:"title"`
		Body     string `json:"body"`
		ImageURL string `json:"image_url"`
	}
	if e := body(c, &in); e != nil {
		return e
	}
	if in.Title == "" {
		return fiber.NewError(400, "title is required")
	}
	id := uuid.New()
	_, e := s.db.Exec("INSERT INTO announcements(id,title,body,image_url,published_at) VALUES($1,$2,$3,$4,now())", id, in.Title, in.Body, in.ImageURL)
	if e != nil {
		return e
	}
	return c.Status(201).JSON(fiber.Map{"id": id})
}
func (s *Server) deleteAnnouncement(c *fiber.Ctx) error {
	_, e := s.db.Exec("DELETE FROM announcements WHERE id=$1", c.Params("id"))
	if e != nil {
		return e
	}
	return c.SendStatus(204)
}
func (s *Server) listRequests(c *fiber.Ctx) error {
	rows, e := s.db.Query(`SELECT r.id::text,v.display_name,v.email,r.description,r.status,r.created_at FROM item_requests r JOIN visitors v ON v.id=r.visitor_id ORDER BY r.created_at DESC`)
	if e != nil {
		return e
	}
	defer rows.Close()
	return rowsJSON(rows, []string{"id", "visitor_name", "visitor_email", "description", "status", "created_at"}, c)
}
func (s *Server) replyRequest(c *fiber.Ctx) error {
	var in struct {
		Message  string   `json:"message"`
		Currency string   `json:"currency"`
		PhotoURL string   `json:"photo_url"`
		Price    *float64 `json:"price"`
	}
	if e := body(c, &in); e != nil {
		return e
	}
	var visitorID string
	e := s.db.QueryRow("SELECT visitor_id::text FROM item_requests WHERE id=$1", c.Params("id")).Scan(&visitorID)
	if e != nil {
		return fiber.NewError(404, "request not found")
	}
	if in.Currency == "" {
		in.Currency = "ILS"
	}
	_, e = s.db.Exec(`INSERT INTO request_responses(id,request_id,message,price,currency,photo_url) VALUES($1,$2,$3,$4,$5,NULLIF($6,'')) ON CONFLICT(request_id) DO UPDATE SET message=EXCLUDED.message,price=EXCLUDED.price,currency=EXCLUDED.currency,photo_url=EXCLUDED.photo_url,created_at=now()`, uuid.New(), c.Params("id"), in.Message, in.Price, in.Currency, in.PhotoURL)
	if e != nil {
		return e
	}
	_, e = s.db.Exec("UPDATE item_requests SET status='answered' WHERE id=$1", c.Params("id"))
	if e != nil {
		return e
	}
	_, _ = s.db.Exec(`INSERT INTO notification_jobs(id,visitor_id,event_type,payload) VALUES($1,$2,'request_answered',jsonb_build_object('title','The warehouse replied to your request','body','Open the website to see the response.','url','/'))`, uuid.New(), visitorID)
	return c.SendStatus(204)
}
func (s *Server) closeRequest(c *fiber.Ctx) error {
	_, e := s.db.Exec("UPDATE item_requests SET status='closed' WHERE id=$1", c.Params("id"))
	if e != nil {
		return e
	}
	return c.SendStatus(204)
}

// notificationWorker retries queued web-push deliveries. A notification failure never rolls back the saved request/event.
func (s *Server) notificationWorker() {
	ticker := time.NewTicker(20 * time.Second)
	defer ticker.Stop()
	for range ticker.C {
		s.processNotifications()
	}
}
func (s *Server) processNotifications() {
	rows, err := s.db.Query(`SELECT id::text,visitor_id::text,payload::text FROM notification_jobs WHERE status IN ('pending','failed') AND next_attempt_at<=now() AND attempts<8 ORDER BY created_at LIMIT 20`)
	if err != nil {
		return
	}
	type job struct{ id, visitor, payload string }
	jobs := []job{}
	for rows.Next() {
		var j job
		if rows.Scan(&j.id, &j.visitor, &j.payload) == nil {
			jobs = append(jobs, j)
		}
	}
	rows.Close()
	for _, j := range jobs {
		_, _ = s.db.Exec(`UPDATE notification_jobs SET status='processing',attempts=attempts+1 WHERE id=$1`, j.id)
		subs, e := s.db.Query(`SELECT endpoint,p256dh,auth_secret FROM notification_subscriptions WHERE visitor_id=$1`, j.visitor)
		if e != nil {
			continue
		}
		delivered := true
		for subs.Next() {
			var endpoint, p256dh, auth string
			if subs.Scan(&endpoint, &p256dh, &auth) != nil {
				delivered = false
				continue
			}
			sub := &webpush.Subscription{Endpoint: endpoint, Keys: webpush.Keys{P256dh: p256dh, Auth: auth}}
			_, sendErr := webpush.SendNotification([]byte(j.payload), sub, &webpush.Options{Subscriber: s.cfg.VAPIDSubject, VAPIDPublicKey: s.cfg.VAPIDPublicKey, VAPIDPrivateKey: s.cfg.VAPIDPrivateKey, TTL: 3600})
			if sendErr != nil {
				delivered = false
			}
		}
		subs.Close()
		if delivered {
			_, _ = s.db.Exec(`UPDATE notification_jobs SET status='sent' WHERE id=$1`, j.id)
		} else {
			_, _ = s.db.Exec(`UPDATE notification_jobs SET status='failed',next_attempt_at=now()+make_interval(mins=>LEAST(60,attempts*5)) WHERE id=$1`, j.id)
		}
	}
}
