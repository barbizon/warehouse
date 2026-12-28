package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/barbizon/warehouse/backend/internal/config"
	"github.com/barbizon/warehouse/backend/internal/db"
	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Integration tests run against a disposable PostgreSQL database named by TEST_DATABASE_URL.
// The public schema of that database is dropped and recreated.

type env struct {
	t    *testing.T
	app  *fiber.App
	srv  *Server
	pool *pgxpool.Pool
}

func newEnv(t *testing.T) *env {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := db.Connect(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if _, err = pool.Exec(ctx, `DROP SCHEMA public CASCADE; CREATE SCHEMA public`); err != nil {
		t.Fatal(err)
	}
	if err = db.Migrate(ctx, pool); err != nil {
		t.Fatal(err)
	}
	cfg := config.Config{AppEnv: "test", SessionSecret: "test-secret-test-secret-test-secret!", AdminUsername: "admin",
		AdminPassword: "admin-password-123", DefaultCurrency: "ILS", CORSOrigins: []string{"https://shop.example"}}
	srv := NewServer(cfg, pool)
	if err = srv.EnsureSuperadmin(ctx); err != nil {
		t.Fatal(err)
	}
	return &env{t: t, app: srv.App(), srv: srv, pool: pool}
}

func (e *env) do(method, path, token string, body any, wantStatus int, out any) {
	e.t.Helper()
	var r io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		r = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, r)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	e.send(req, wantStatus, out)
}

func (e *env) send(req *http.Request, wantStatus int, out any) {
	e.t.Helper()
	resp, err := e.app.Test(req, 10000)
	if err != nil {
		e.t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != wantStatus {
		e.t.Fatalf("%s %s: status %d, want %d: %s", req.Method, req.URL.Path, resp.StatusCode, wantStatus, raw)
	}
	if out != nil {
		if err = json.Unmarshal(raw, out); err != nil {
			e.t.Fatalf("%s %s: decode %s: %v", req.Method, req.URL.Path, raw, err)
		}
	}
}

type authResp struct {
	Token string   `json:"token"`
	User  userJSON `json:"user"`
}

func (e *env) staffLogin(user, pw string) string {
	var a authResp
	e.do("POST", "/api/v1/auth/login", "", map[string]string{"email": user, "password": pw}, 200, &a)
	return a.Token
}

func (e *env) visitor(email string) string {
	var a authResp
	e.do("POST", "/api/v1/auth/register", "", map[string]any{"email": email, "name": "Visitor " + email, "password": "visitor-pass", "accept_terms": true}, 201, &a)
	return a.Token
}

// warehouse creates a warehouse plus its owner and returns the warehouse and an owner token.
// New warehouses start on Free; tests that do not test plans run on Pro.
func (e *env) warehouse(admin, slug string) (Warehouse, string) {
	var w Warehouse
	e.do("POST", "/api/v1/platform/warehouses", admin, map[string]string{"slug": slug, "name": "WH " + slug}, 201, &w)
	e.do("PATCH", "/api/v1/platform/warehouses/"+w.ID+"/plan", admin, map[string]any{"plan": "pro"}, 200, nil)
	e.do("POST", "/api/v1/platform/staff", admin, map[string]string{"email": slug + "-owner@example.com", "name": "Owner", "password": "owner-password", "warehouse_id": w.ID}, 201, nil)
	return w, e.staffLogin(slug+"-owner@example.com", "owner-password")
}

func future(h int) string {
	return time.Now().Add(time.Duration(h) * time.Hour).UTC().Format(time.RFC3339)
}

func TestVisitorAuth(t *testing.T) {
	e := newEnv(t)
	tok := e.visitor("anna@example.com")
	var me userJSON
	e.do("GET", "/api/v1/auth/me", tok, nil, 200, &me)
	if me.Role != roleVisitor || me.Email != "anna@example.com" {
		t.Fatalf("me = %+v", me)
	}
	e.do("POST", "/api/v1/auth/register", "", map[string]any{"email": "ANNA@example.com", "name": "A", "password": "another-pass", "accept_terms": true}, 409, nil)
	e.do("POST", "/api/v1/auth/register", "", map[string]any{"email": "bad", "name": "A", "password": "another-pass", "accept_terms": true}, 400, nil)
	e.do("POST", "/api/v1/auth/register", "", map[string]any{"email": "b@example.com", "name": "A", "password": "short", "accept_terms": true}, 400, nil)
	e.do("POST", "/api/v1/auth/register", "", map[string]any{"email": "c@example.com", "name": "A", "password": "another-pass"}, 400, nil)
	e.do("POST", "/api/v1/auth/login", "", map[string]string{"email": "anna@example.com", "password": "wrong-pass"}, 401, nil)
	e.do("POST", "/api/v1/auth/login", "", map[string]string{"email": "Anna@Example.com", "password": "visitor-pass"}, 200, nil)
	e.do("PUT", "/api/v1/auth/password", tok, map[string]string{"current_password": "visitor-pass", "new_password": "new-visitor-pass"}, 204, nil)
	e.do("POST", "/api/v1/auth/login", "", map[string]string{"email": "anna@example.com", "password": "new-visitor-pass"}, 200, nil)

	var stored string
	if err := e.pool.QueryRow(context.Background(), `SELECT password_hash FROM visitors`).Scan(&stored); err != nil || stored == "new-visitor-pass" || len(stored) < 50 {
		t.Fatalf("password not hashed: %q %v", stored, err)
	}
}

func TestTokensRejected(t *testing.T) {
	e := newEnv(t)
	e.do("GET", "/api/v1/auth/me", "", nil, 401, nil)
	e.do("GET", "/api/v1/auth/me", "not-a-token", nil, 401, nil)
	// alg=none token with a superadmin claim
	none := "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJyb2xlIjoic3VwZXJhZG1pbiIsInN1YiI6IngiLCJleHAiOjk5OTk5OTk5OTl9."
	e.do("GET", "/api/v1/platform/warehouses", none, nil, 401, nil)
	other := NewServer(config.Config{SessionSecret: "a-completely-different-secret-value!!"}, nil)
	forged, _ := other.issueToken(roleSuperadmin, "00000000-0000-0000-0000-000000000000")
	e.do("GET", "/api/v1/platform/warehouses", forged, nil, 401, nil)
}

func TestAccessControl(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	a, ownerA := e.warehouse(admin, "alpha")
	b, _ := e.warehouse(admin, "beta")
	vis := e.visitor("v@example.com")

	e.do("GET", "/api/v1/admin/warehouses/"+a.ID+"/items", "", nil, 401, nil)
	e.do("GET", "/api/v1/admin/warehouses/"+a.ID+"/items", vis, nil, 403, nil)
	e.do("GET", "/api/v1/admin/warehouses/"+a.ID+"/items", ownerA, nil, 200, nil)
	e.do("GET", "/api/v1/admin/warehouses/"+b.ID+"/items", ownerA, nil, 403, nil)
	e.do("POST", "/api/v1/admin/warehouses/"+b.ID+"/items", ownerA, map[string]any{"name": "x", "category": "unspecified"}, 403, nil)
	e.do("GET", "/api/v1/admin/warehouses/"+b.ID+"/items", admin, nil, 200, nil)
	e.do("GET", "/api/v1/platform/staff", ownerA, nil, 403, nil)
	e.do("POST", "/api/v1/platform/warehouses", ownerA, map[string]string{"slug": "gamma", "name": "G"}, 403, nil)

	// An item of warehouse A cannot be changed through warehouse B's scope by B's admin path.
	var item Item
	e.do("POST", "/api/v1/admin/warehouses/"+a.ID+"/items", ownerA, map[string]any{"name": "Chair", "category": "furniture"}, 201, &item)
	e.do("DELETE", "/api/v1/admin/warehouses/"+b.ID+"/items/"+item.ID, admin, nil, 404, nil)

	// A deleted owner loses access at once.
	var staff []staffAccount
	e.do("GET", "/api/v1/platform/staff", admin, nil, 200, &staff)
	for i := range staff {
		if staff[i].Email == "alpha-owner@example.com" {
			e.do("DELETE", "/api/v1/platform/staff/"+staff[i].ID, admin, nil, 204, nil)
		}
		if staff[i].Role == roleSuperadmin {
			e.do("DELETE", "/api/v1/platform/staff/"+staff[i].ID, admin, nil, 404, nil)
		}
	}
	e.do("GET", "/api/v1/admin/warehouses/"+a.ID+"/items", ownerA, nil, 401, nil)
}

func TestRSVP(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	var ev, draft Event
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/events", owner, map[string]string{"title": "Winter opening", "starts_at": future(48), "status": "published"}, 201, &ev)
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/events", owner, map[string]string{"title": "Draft", "starts_at": future(72), "status": "draft"}, 201, &draft)
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/events", owner, map[string]string{"title": "Bad", "starts_at": future(5), "ends_at": future(4)}, 400, nil)

	// A garage sale carries several photos; the first is the cover, and one sale can be opened on its own.
	var sale, open Event
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/events", owner, map[string]any{"title": "Garage sale", "starts_at": future(96),
		"photo_urls": []string{"https://img.example/a.jpg", "https://img.example/b.jpg"}}, 201, &sale)
	if len(sale.PhotoURLs) != 2 || sale.ImageURL != "https://img.example/a.jpg" {
		t.Fatalf("sale photos: %+v", sale)
	}
	e.do("GET", "/api/v1/events/"+sale.ID, "", nil, 200, &open)
	if open.Title != "Garage sale" || len(open.PhotoURLs) != 2 {
		t.Fatalf("public sale: %+v", open)
	}
	e.do("GET", "/api/v1/events/"+draft.ID, "", nil, 404, nil)
	e.do("DELETE", "/api/v1/admin/warehouses/"+w.ID+"/events/"+sale.ID, owner, nil, 204, nil)

	v1, v2 := e.visitor("one@example.com"), e.visitor("two@example.com")
	var got Event
	e.do("PUT", "/api/v1/events/"+ev.ID+"/rsvp", v1, map[string]string{"status": "coming"}, 200, &got)
	e.do("PUT", "/api/v1/events/"+ev.ID+"/rsvp", v2, map[string]string{"status": "coming"}, 200, nil)
	e.do("PUT", "/api/v1/events/"+ev.ID+"/rsvp", v1, map[string]string{"status": "not_coming"}, 200, &got)
	if got.ComingCount != 1 || got.NotComingCount != 1 || got.MyStatus == nil || *got.MyStatus != "not_coming" {
		t.Fatalf("after change: %+v", got)
	}
	e.do("PUT", "/api/v1/events/"+ev.ID+"/rsvp", v1, map[string]string{"status": "maybe"}, 400, nil)
	e.do("PUT", "/api/v1/events/"+draft.ID+"/rsvp", v1, map[string]string{"status": "coming"}, 404, nil)

	var n int
	_ = e.pool.QueryRow(context.Background(), `SELECT count(*) FROM attendance WHERE event_id=$1`, ev.ID).Scan(&n)
	if n != 2 {
		t.Fatalf("attendance rows = %d, want 2", n)
	}
	var public []Event
	e.do("GET", "/api/v1/warehouses/alpha/events", v1, nil, 200, &public)
	if len(public) != 1 || public[0].MyStatus == nil || *public[0].MyStatus != "not_coming" {
		t.Fatalf("public events: %+v", public)
	}
	var attendees []map[string]any
	e.do("GET", "/api/v1/admin/warehouses/"+w.ID+"/events/"+ev.ID+"/attendance", owner, nil, 200, &attendees)
	if len(attendees) != 2 || attendees[0]["visitor_name"] == "" {
		t.Fatalf("attendees: %+v", attendees)
	}
	// Publishing the draft later makes it public.
	e.do("PUT", "/api/v1/admin/warehouses/"+w.ID+"/events/"+draft.ID, owner, map[string]string{"title": "Now public", "starts_at": future(72), "status": "published"}, 200, nil)
	e.do("GET", "/api/v1/events/upcoming", "", nil, 200, &public)
	if len(public) != 2 {
		t.Fatalf("upcoming = %d, want 2", len(public))
	}
	e.do("DELETE", "/api/v1/events/"+ev.ID+"/rsvp", v2, nil, 200, &got)
	if got.ComingCount != 0 || got.MyStatus != nil {
		t.Fatalf("after withdrawing: %+v", got)
	}
}

func TestInventory(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	var item Item
	price := 120.5
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Oak table", "category": "furniture", "price": price,
		"photo_urls": []string{"https://img.example/1.jpg", "/api/v1/images/0b5c1b9e-6c1e-4a51-9a63-4f7a4f0b0d11"}}, 201, &item)
	if item.Price == nil || *item.Price != price || len(item.PhotoURLs) != 2 || item.Currency != "ILS" || item.Status != "available" {
		t.Fatalf("created: %+v", item)
	}
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "x", "category": "unspecified", "photo_urls": []string{"javascript:alert(1)"}}, 400, nil)
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "x", "category": "unspecified", "price": -1}, 400, nil)
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "", "category": "unspecified"}, 400, nil)
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "x", "category": "Furniture"}, 400, nil)
	var plain Item
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Box of odds"}, 201, &plain)
	if plain.Category != "unspecified" {
		t.Fatalf("category without a choice = %q", plain.Category)
	}
	e.do("DELETE", "/api/v1/admin/warehouses/"+w.ID+"/items/"+plain.ID, owner, nil, 204, nil)

	e.do("PUT", "/api/v1/admin/warehouses/"+w.ID+"/items/"+item.ID, owner, map[string]any{"name": "Oak table (large)", "category": "furniture", "price": 150}, 200, &item)
	if item.Name != "Oak table (large)" || len(item.PhotoURLs) != 0 {
		t.Fatalf("updated: %+v", item)
	}
	e.do("PATCH", "/api/v1/admin/warehouses/"+w.ID+"/items/"+item.ID+"/status", owner, map[string]string{"status": "sold"}, 200, &item)
	if item.Status != "sold" || item.SoldAt == nil {
		t.Fatalf("sold: %+v", item)
	}
	var list []Item
	e.do("GET", "/api/v1/warehouses/alpha/items", "", nil, 200, &list)
	if len(list) != 0 {
		t.Fatalf("available list has sold item")
	}
	e.do("GET", "/api/v1/warehouses/alpha/items?status=sold", "", nil, 200, &list)
	if len(list) != 1 {
		t.Fatalf("sold list = %d", len(list))
	}
	e.do("GET", "/api/v1/items?status=sold", "", nil, 200, &list)
	if len(list) != 1 || list[0].ID != item.ID {
		t.Fatalf("all sold items = %+v", list)
	}
	e.do("GET", "/api/v1/items", "", nil, 200, &list)
	if len(list) != 0 {
		t.Fatalf("all available items = %d", len(list))
	}
	e.do("GET", "/api/v1/items?status=all&limit=1&offset=0", "", nil, 200, &list)
	if len(list) != 1 {
		t.Fatalf("first page = %d items, want 1", len(list))
	}
	e.do("GET", "/api/v1/items?status=all&limit=1&offset=5", "", nil, 200, &list)
	if len(list) != 0 {
		t.Fatalf("page past the end = %d items", len(list))
	}
	e.do("GET", "/api/v1/items?limit=0", "", nil, 400, nil)
	e.do("GET", "/api/v1/items/"+item.ID, "", nil, 200, &item)
	e.do("GET", "/api/v1/items/not-a-uuid", "", nil, 404, nil)

	// A deactivated warehouse disappears from the public site.
	e.do("PATCH", "/api/v1/platform/warehouses/"+w.ID+"/active", admin, map[string]bool{"active": false}, 200, nil)
	e.do("GET", "/api/v1/items/"+item.ID, "", nil, 404, nil)
	e.do("GET", "/api/v1/warehouses/alpha", "", nil, 404, nil)
}

func TestRequestsAreVisitorPrivate(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	wb, ownerB := e.warehouse(admin, "beta")
	var item Item
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Blue cups", "category": "tableware"}, 201, &item)
	jobs := func(where string) int {
		var n int
		if err := e.pool.QueryRow(ctx, `SELECT count(*) FROM notification_jobs WHERE `+where).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	// Only beta's owners get a notice for general requests.
	var wh Warehouse
	e.do("PATCH", "/api/v1/platform/warehouses/"+wb.ID+"/notify", owner, map[string]bool{"notify_requests": true}, 403, nil)
	e.do("PATCH", "/api/v1/platform/warehouses/"+wb.ID+"/notify", admin, map[string]bool{"notify_requests": true}, 200, &wh)
	if !wh.NotifyRequests {
		t.Fatalf("notify flag: %+v", wh)
	}

	anna, ben := e.visitor("anna@example.com"), e.visitor("ben@example.com")
	var general, question ItemRequest
	e.do("POST", "/api/v1/requests", anna, map[string]any{"description": "Looking for a round table"}, 201, &general)
	if general.WarehouseSlug != "" || general.Item != nil || general.Status != "pending" {
		t.Fatalf("general request: %+v", general)
	}
	if n := jobs(`staff_id IN (SELECT id FROM staff_accounts WHERE username='beta-owner@example.com')`); n != 1 {
		t.Fatalf("beta owner notices = %d, want 1", n)
	}
	if n := jobs(`staff_id IN (SELECT id FROM staff_accounts WHERE username='alpha-owner@example.com')`); n != 0 {
		t.Fatalf("alpha owner notices = %d, want 0", n)
	}
	e.do("POST", "/api/v1/requests", anna, map[string]any{"item_id": item.ID, "description": "Do you have 6 of these?"}, 201, &question)
	if question.WarehouseSlug != "alpha" || question.Item == nil || question.Item.Name != "Blue cups" {
		t.Fatalf("item question: %+v", question)
	}
	if n := jobs(`staff_id IN (SELECT id FROM staff_accounts WHERE username='alpha-owner@example.com')`); n != 1 {
		t.Fatalf("alpha owner notices after the item question = %d, want 1", n)
	}
	e.do("POST", "/api/v1/requests", ben, map[string]any{"item_id": "not-a-uuid", "description": "x"}, 404, nil)
	e.do("POST", "/api/v1/requests", ben, map[string]any{"description": "   "}, 400, nil)
	e.do("POST", "/api/v1/requests", "", map[string]any{"description": "x"}, 401, nil)

	// Beta sees the general request but not alpha's item question.
	var list []ItemRequest
	e.do("GET", "/api/v1/admin/requests", ownerB, nil, 200, &list)
	if len(list) != 1 || list[0].ID != general.ID || list[0].VisitorName == "" || list[0].VisitorEmail != "" {
		t.Fatalf("beta's list: %+v", list)
	}
	var unseen struct{ Count int }
	e.do("GET", "/api/v1/admin/requests/unseen", owner, nil, 200, &unseen)
	if unseen.Count != 2 {
		t.Fatalf("alpha unseen = %d, want 2", unseen.Count)
	}
	e.do("POST", "/api/v1/admin/requests/seen", owner, nil, 204, nil)
	e.do("GET", "/api/v1/admin/requests/unseen", owner, nil, 200, &unseen)
	if unseen.Count != 0 {
		t.Fatalf("alpha unseen after opening = %d", unseen.Count)
	}

	_, err := e.pool.Exec(ctx, `INSERT INTO push_subscriptions(endpoint, visitor_id, p256dh, auth) SELECT 'https://push.example/1', id, 'k', 'a' FROM visitors WHERE email='anna@example.com'`)
	if err != nil {
		t.Fatal(err)
	}
	e.do("PUT", "/api/v1/admin/requests/"+question.ID+"/reply", ownerB, map[string]any{"message": "hi"}, 404, nil)
	e.do("PUT", "/api/v1/admin/requests/"+general.ID+"/reply", admin, map[string]any{"message": "hi"}, 403, nil)
	e.do("PUT", "/api/v1/admin/requests/"+general.ID+"/reply", owner, map[string]any{"message": ""}, 400, nil)

	// Both warehouses answer the general request; each owner sees only their own answer.
	var replied ItemRequest
	e.do("PUT", "/api/v1/admin/requests/"+general.ID+"/reply", owner, map[string]any{"message": "We have one, 300", "price": 300}, 200, &replied)
	e.do("PUT", "/api/v1/admin/requests/"+general.ID+"/reply", ownerB,
		map[string]any{"message": "Ours is oak", "price": 450, "photo_url": "https://img.example/t.jpg"}, 200, &replied)
	if replied.Status != "answered" || len(replied.Replies) != 1 || replied.Replies[0].WarehouseSlug != "beta" {
		t.Fatalf("beta's view after replying: %+v", replied)
	}
	e.do("PUT", "/api/v1/admin/requests/"+general.ID+"/reply", ownerB, map[string]any{"message": "Ours is oak, 400", "price": 400}, 200, &replied)
	if len(replied.Replies) != 1 || replied.Replies[0].Message != "Ours is oak, 400" {
		t.Fatalf("beta's edited answer: %+v", replied)
	}
	e.do("GET", "/api/v1/admin/requests", admin, nil, 200, &list)
	if len(list) != 2 || list[0].VisitorEmail != "anna@example.com" {
		t.Fatalf("admin's list: %+v", list)
	}
	for i := range list {
		if list[i].ID == general.ID && len(list[i].Replies) != 2 {
			t.Fatalf("admin sees %d answers, want 2", len(list[i].Replies))
		}
	}

	var mine []ItemRequest
	e.do("GET", "/api/v1/me/requests", anna, nil, 200, &mine)
	if len(mine) != 2 || mine[1].ID != general.ID || len(mine[1].Replies) != 2 || mine[1].VisitorEmail != "" {
		t.Fatalf("anna's requests: %+v", mine)
	}
	e.do("GET", "/api/v1/me/requests", ben, nil, 200, &mine)
	if len(mine) != 0 {
		t.Fatalf("ben sees %d requests of others", len(mine))
	}

	var payload string
	if err = e.pool.QueryRow(ctx, `SELECT payload::text FROM notification_jobs WHERE visitor_id IS NOT NULL ORDER BY created_at LIMIT 1`).Scan(&payload); err != nil {
		t.Fatalf("no notification queued: %v", err)
	}
	var p pushPayload
	_ = json.Unmarshal([]byte(payload), &p)
	if p.URL != "/#/requests" || p.Text["en"].Body != "We have one, 300" || p.Text["he"].Title != "תשובה חדשה מWH alpha" {
		t.Fatalf("payload: %s", payload)
	}

	// Owners close only questions about their own items; the main admin closes anything.
	var closed ItemRequest
	e.do("PATCH", "/api/v1/admin/requests/"+general.ID+"/status", owner, map[string]string{"status": "closed"}, 403, nil)
	e.do("PATCH", "/api/v1/admin/requests/"+question.ID+"/status", owner, map[string]string{"status": "closed"}, 200, &closed)
	e.do("PATCH", "/api/v1/admin/requests/"+general.ID+"/status", admin, map[string]string{"status": "closed"}, 200, &closed)
	if closed.Status != "closed" {
		t.Fatalf("close: %+v", closed)
	}
}

func TestStaffPushSubscription(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	_, owner := e.warehouse(admin, "alpha")
	sub := map[string]any{"endpoint": "https://fcm.googleapis.com/fcm/send/staff", "keys": map[string]string{"p256dh": "k", "auth": "a"}}
	e.do("POST", "/api/v1/push/subscriptions", owner, sub, 204, nil)
	var n int
	if err := e.pool.QueryRow(context.Background(), `SELECT count(*) FROM push_subscriptions WHERE staff_id IS NOT NULL AND visitor_id IS NULL`).Scan(&n); err != nil || n != 1 {
		t.Fatalf("staff subscriptions = %d, %v", n, err)
	}
	e.do("DELETE", "/api/v1/push/subscriptions", owner, map[string]string{"endpoint": "https://fcm.googleapis.com/fcm/send/staff"}, 204, nil)
	if err := e.pool.QueryRow(context.Background(), `SELECT count(*) FROM push_subscriptions`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("subscriptions after removing = %d, %v", n, err)
	}
}

func TestPushSubscriptionAndDelivery(t *testing.T) {
	e := newEnv(t)
	tok := e.visitor("anna@example.com")
	sub := map[string]any{"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "keys": map[string]string{"p256dh": "key1", "auth": "auth1"}}
	e.do("POST", "/api/v1/push/subscriptions", tok, sub, 204, nil)
	sub["keys"] = map[string]string{"p256dh": "key2", "auth": "auth2"}
	sub["lang"] = "he"
	e.do("POST", "/api/v1/push/subscriptions", tok, sub, 204, nil)
	e.do("POST", "/api/v1/push/subscriptions", tok, map[string]any{"endpoint": "https://fcm.googleapis.com/x", "lang": "fr", "keys": map[string]string{"p256dh": "k", "auth": "a"}}, 400, nil)
	e.do("POST", "/api/v1/push/subscriptions", tok, map[string]any{"endpoint": "http://insecure", "keys": map[string]string{"p256dh": "k", "auth": "a"}}, 400, nil)
	var n int
	var key string
	var lang string
	_ = e.pool.QueryRow(context.Background(), `SELECT count(*), max(p256dh), max(lang) FROM push_subscriptions`).Scan(&n, &key, &lang)
	if n != 1 || key != "key2" || lang != "he" {
		t.Fatalf("subscriptions = %d (%s)", n, key)
	}
	// Without VAPID keys the test endpoint reports that push is off.
	e.do("POST", "/api/v1/push/test", tok, nil, 503, nil)
	e.do("DELETE", "/api/v1/push/subscriptions", tok, map[string]string{"endpoint": "https://fcm.googleapis.com/fcm/send/abc"}, 204, nil)
	_ = e.pool.QueryRow(context.Background(), `SELECT count(*) FROM push_subscriptions`).Scan(&n)
	if n != 0 {
		t.Fatalf("subscription not removed")
	}
}

func TestPushWorkerDropsExpiredSubscriptions(t *testing.T) {
	e := newEnv(t)
	e.visitor("anna@example.com")
	gone := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusGone) }))
	defer gone.Close()
	ok := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") == "" || r.Header.Get("Content-Encoding") != "aes128gcm" {
			w.WriteHeader(400)
			return
		}
		w.WriteHeader(http.StatusCreated)
	}))
	defer ok.Close()
	ctx := context.Background()
	priv, pub, err := generateTestVAPID()
	if err != nil {
		t.Fatal(err)
	}
	e.srv.cfg.VAPIDPrivateKey, e.srv.cfg.VAPIDPublicKey, e.srv.cfg.VAPIDSubject = priv, pub, "mailto:test@example.com"
	// Real browser keys are needed to encrypt; use a valid P-256 public key and 16-byte auth secret.
	p256dh, auth := testSubscriberKeys(t)
	for _, endpoint := range []string{gone.URL + "/gone", ok.URL + "/ok"} {
		if _, err = e.pool.Exec(ctx, `INSERT INTO push_subscriptions(endpoint, visitor_id, p256dh, auth) SELECT $1, id, $2, $3 FROM visitors`, endpoint, p256dh, auth); err != nil {
			t.Fatal(err)
		}
	}
	var vid string
	_ = e.pool.QueryRow(ctx, `SELECT id::text FROM visitors`).Scan(&vid)
	if err = e.srv.enqueue(ctx, "", []string{vid}, pushPayload{URL: "/", Text: map[string]pushText{"en": {Title: "t", Body: "b"}}}); err != nil {
		t.Fatal(err)
	}
	e.srv.ProcessNotifications(ctx)
	var status string
	var subs int
	_ = e.pool.QueryRow(ctx, `SELECT status FROM notification_jobs`).Scan(&status)
	_ = e.pool.QueryRow(ctx, `SELECT count(*) FROM push_subscriptions`).Scan(&subs)
	if status != "sent" || subs != 1 {
		t.Fatalf("status=%s subs=%d, want sent and 1", status, subs)
	}
}

func TestImageUpload(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	png := []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\rIDATx\x9cc\xf8\xff\xff?\x00\x05\xfe\x02\xfe\xa7V\xbd\xfa\x00\x00\x00\x00IEND\xaeB`\x82")
	upload := func(token string, data []byte, want int) map[string]string {
		var buf bytes.Buffer
		mw := multipart.NewWriter(&buf)
		fw, _ := mw.CreateFormFile("file", "photo.png")
		_, _ = fw.Write(data)
		_ = mw.Close()
		req := httptest.NewRequest("POST", "/api/v1/admin/images", &buf)
		req.Header.Set("Content-Type", mw.FormDataContentType())
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		out := map[string]string{}
		var target any
		if want == 201 {
			target = &out
		}
		e.send(req, want, target)
		return out
	}
	upload("", png, 401)
	upload(e.visitor("v@example.com"), png, 403)
	upload(admin, []byte("<html><script>alert(1)</script></html>"), 400)
	res := upload(admin, png, 201)

	req := httptest.NewRequest("GET", res["url"], nil)
	resp, err := e.app.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "image/png" || !bytes.Equal(body, png) {
		t.Fatalf("download: %d %s", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
}

func TestCORS(t *testing.T) {
	e := newEnv(t)
	for origin, allowed := range map[string]bool{"https://shop.example": true, "https://evil.example": false} {
		req := httptest.NewRequest("OPTIONS", "/api/v1/warehouses", nil)
		req.Header.Set("Origin", origin)
		req.Header.Set("Access-Control-Request-Method", "POST")
		resp, err := e.app.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		got := resp.Header.Get("Access-Control-Allow-Origin")
		if (got == origin) != allowed {
			t.Fatalf("origin %s: allow-origin=%q", origin, got)
		}
	}
	var health map[string]any
	e.do("GET", "/health", "", nil, 200, &health)
	if health["database"] != "ok" {
		t.Fatalf("health: %v", health)
	}
	e.do("GET", "/api/v1/nope", "", nil, 404, nil)
}

func TestOneLoginForEveryone(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	var w Warehouse
	e.do("POST", "/api/v1/platform/warehouses", admin, map[string]string{"slug": "beta", "name": "WH beta"}, 201, &w)
	e.do("POST", "/api/v1/platform/staff", admin, map[string]string{"email": "not-an-email", "name": "Owner", "password": "owner-password", "warehouse_id": w.ID}, 400, nil)
	e.do("POST", "/api/v1/platform/staff", admin, map[string]string{"email": "Owner@Example.com", "name": "Owner", "password": "owner-password", "warehouse_id": w.ID}, 201, nil)
	e.visitor("guest@example.com")

	var owner, guest authResp
	e.do("POST", "/api/v1/auth/login", "", map[string]string{"email": " owner@example.com ", "password": "owner-password"}, 200, &owner)
	e.do("POST", "/api/v1/auth/login", "", map[string]string{"email": "guest@example.com", "password": "visitor-pass"}, 200, &guest)
	if owner.User.Role != "owner" || owner.User.Email != "owner@example.com" || guest.User.Role != "visitor" {
		t.Fatalf("roles: owner=%+v guest=%+v", owner.User, guest.User)
	}
	e.do("POST", "/api/v1/auth/login", "", map[string]string{"email": "owner@example.com", "password": "wrong-password"}, 401, nil)

	var boss authResp
	e.do("POST", "/api/v1/platform/staff", admin, map[string]string{"email": "boss@example.com", "name": "Boss", "password": "boss-password", "role": "superadmin"}, 201, nil)
	e.do("POST", "/api/v1/auth/login", "", map[string]string{"email": "boss@example.com", "password": "boss-password"}, 200, &boss)
	if boss.User.Role != "superadmin" || boss.User.WarehouseID != nil {
		t.Fatalf("second main admin: %+v", boss.User)
	}
	owner2 := e.staffLogin("owner@example.com", "owner-password")
	e.do("POST", "/api/v1/platform/staff", owner2, map[string]string{"email": "x@example.com", "name": "X", "password": "owner-password", "role": "superadmin"}, 403, nil)
}

func TestSearchPlaceAndAvatar(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Round oak table", "description": "seats six", "category": "furniture"}, 201, nil)
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Blue cups", "category": "tableware"}, 201, nil)

	// A sale with a place on the map; half a position is refused.
	sale := map[string]any{"title": "Garage sale", "starts_at": future(24), "address": "12 Harbour St, Haifa", "lat": 32.82, "lng": 34.99}
	var ev Event
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/events", owner, sale, 201, &ev)
	if ev.Address != "12 Harbour St, Haifa" || ev.Lat == nil || *ev.Lat != 32.82 {
		t.Fatalf("sale place: %+v", ev)
	}
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/events", owner, map[string]any{"title": "x", "starts_at": future(24), "lat": 32.8}, 400, nil)

	var res SearchResult
	e.do("GET", "/api/v1/search?q=oak%20TABLE", "", nil, 200, &res)
	if len(res.Items) != 1 || res.Items[0].Name != "Round oak table" || len(res.Events) != 0 {
		t.Fatalf("search oak table: %+v", res)
	}
	e.do("GET", "/api/v1/search?q=haifa", "", nil, 200, &res)
	if len(res.Events) != 1 || len(res.Items) != 0 {
		t.Fatalf("search by sale address: %+v", res)
	}
	e.do("GET", "/api/v1/search?q=100%25", "", nil, 200, &res)
	if len(res.Items)+len(res.Events) != 0 {
		t.Fatalf("a percent sign matched everything: %+v", res)
	}
	e.do("GET", "/api/v1/search?q=a", "", nil, 400, nil)

	// Profile photos for visitors and staff.
	png := []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\rIDATx\x9cc\xf8\xff\xff?\x00\x05\xfe\x02\xfe\xa7V\xbd\xfa\x00\x00\x00\x00IEND\xaeB`\x82")
	setAvatar := func(token string, want int) {
		var buf bytes.Buffer
		mw := multipart.NewWriter(&buf)
		fw, _ := mw.CreateFormFile("file", "me.png")
		_, _ = fw.Write(png)
		_ = mw.Close()
		req := httptest.NewRequest("PUT", "/api/v1/me/avatar", &buf)
		req.Header.Set("Content-Type", mw.FormDataContentType())
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		e.send(req, want, nil)
	}
	vis := e.visitor("v@example.com")
	setAvatar("", 401)
	setAvatar(vis, 200)
	setAvatar(owner, 200)
	var me userJSON
	e.do("GET", "/api/v1/auth/me", vis, nil, 200, &me)
	if !strings.HasPrefix(me.AvatarURL, "/api/v1/images/") {
		t.Fatalf("visitor avatar = %q", me.AvatarURL)
	}
	e.do("GET", "/api/v1/auth/me", owner, nil, 200, &me)
	if me.AvatarURL == "" {
		t.Fatal("owner avatar not saved")
	}
	e.do("DELETE", "/api/v1/me/avatar", vis, nil, 204, nil)
	e.do("GET", "/api/v1/auth/me", vis, nil, 200, &me)
	if me.AvatarURL != "" {
		t.Fatalf("avatar after removing = %q", me.AvatarURL)
	}
}

func TestQuestionsOnItemsAndSales(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	_, other := e.warehouse(admin, "beta")
	vis := e.visitor("q@example.com")

	var open, closed Item
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Oak chair"}, 201, &open)
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Clock", "questions_allowed": false}, 201, &closed)
	if !open.QuestionsAllowed || closed.QuestionsAllowed {
		t.Fatalf("questions default on, can be turned off: %v %v", open.QuestionsAllowed, closed.QuestionsAllowed)
	}
	e.do("POST", "/api/v1/requests", vis, map[string]any{"item_id": closed.ID, "description": "price?"}, 403, nil)
	e.do("POST", "/api/v1/requests", vis, map[string]any{"item_id": open.ID, "description": "price?"}, 201, nil)

	// A question about a sale goes to that sale's warehouse only.
	var sale Event
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/events", owner, map[string]any{"title": "Garage sale", "starts_at": future(24), "status": "published"}, 201, &sale)
	var r ItemRequest
	e.do("POST", "/api/v1/requests", vis, map[string]any{"event_id": sale.ID, "description": "is there parking?"}, 201, &r)
	if r.Sale == nil || r.Sale.Name != "Garage sale" || r.WarehouseSlug != "alpha" {
		t.Fatalf("sale question: %+v", r)
	}
	e.do("POST", "/api/v1/requests", vis, map[string]any{"event_id": sale.ID, "item_id": open.ID, "description": "x"}, 400, nil)
	var seen []ItemRequest
	e.do("GET", "/api/v1/admin/requests", other, nil, 200, &seen)
	if len(seen) != 0 {
		t.Fatalf("other warehouse sees questions it was not asked: %+v", seen)
	}
	e.do("PATCH", "/api/v1/admin/requests/"+r.ID+"/status", owner, map[string]any{"status": "closed"}, 200, nil)

	// Turning questions off on the sale stops new ones.
	sale2 := map[string]any{"title": "Garage sale", "starts_at": future(24), "status": "published", "questions_allowed": false}
	e.do("PUT", "/api/v1/admin/warehouses/"+w.ID+"/events/"+sale.ID, owner, sale2, 200, &sale)
	if sale.QuestionsAllowed {
		t.Fatal("sale questions still on")
	}
	e.do("POST", "/api/v1/requests", vis, map[string]any{"event_id": sale.ID, "description": "again"}, 403, nil)
}

func TestStaffActAsVisitors(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	a, ownerA := e.warehouse(admin, "alpha")
	b, ownerB := e.warehouse(admin, "beta")

	var mine, theirs Item
	e.do("POST", "/api/v1/admin/warehouses/"+a.ID+"/items", ownerA, map[string]any{"name": "Lamp"}, 201, &mine)
	e.do("POST", "/api/v1/admin/warehouses/"+b.ID+"/items", ownerB, map[string]any{"name": "Clock"}, 201, &theirs)

	// An owner asks about another warehouse's item, never about their own.
	e.do("POST", "/api/v1/requests", ownerA, map[string]any{"item_id": mine.ID, "description": "mine?"}, 403, nil)
	var q ItemRequest
	e.do("POST", "/api/v1/requests", ownerA, map[string]any{"item_id": theirs.ID, "description": "does it tick?"}, 201, &q)

	// The answering owner sees who asked, with the asker's warehouse.
	var forB []ItemRequest
	e.do("GET", "/api/v1/admin/requests", ownerB, nil, 200, &forB)
	if len(forB) != 1 || forB[0].VisitorName != "Owner · WH alpha" {
		t.Fatalf("owner B's list: %+v", forB)
	}
	e.do("PUT", "/api/v1/admin/requests/"+q.ID+"/reply", ownerB, map[string]any{"message": "yes"}, 200, nil)

	// The asker sees the answer on their own list, and not as a request to answer.
	var asked []ItemRequest
	e.do("GET", "/api/v1/me/requests", ownerA, nil, 200, &asked)
	if len(asked) != 1 || len(asked[0].Replies) != 1 {
		t.Fatalf("owner A's questions: %+v", asked)
	}
	var general ItemRequest
	e.do("POST", "/api/v1/requests", ownerA, map[string]any{"description": "a round table"}, 201, &general)
	var forA []ItemRequest
	e.do("GET", "/api/v1/admin/requests", ownerA, nil, 200, &forA)
	for i := range forA {
		if forA[i].ID == general.ID {
			t.Fatal("owner A is asked to answer their own request")
		}
	}

	// The main admin asks and marks interest too.
	var sale Event
	e.do("POST", "/api/v1/admin/warehouses/"+b.ID+"/events", ownerB, map[string]any{"title": "Garage sale", "starts_at": future(24), "status": "published"}, 201, &sale)
	e.do("PUT", "/api/v1/events/"+sale.ID+"/rsvp", admin, map[string]string{"status": "coming"}, 200, nil)
	e.do("POST", "/api/v1/requests", admin, map[string]any{"event_id": sale.ID, "description": "parking?"}, 201, nil)
	e.do("GET", "/api/v1/me/requests", admin, nil, 200, &asked)
	if len(asked) != 1 {
		t.Fatalf("admin's questions: %+v", asked)
	}
}

func TestItemFavorites(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	a, owner := e.warehouse(admin, "alpha")
	var it Item
	e.do("POST", "/api/v1/admin/warehouses/"+a.ID+"/items", owner, map[string]any{"name": "Lamp"}, 201, &it)

	heart := func(method, device string, want int) {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1/items/"+it.ID+"/favorite", nil)
		req.Header.Set("X-Device-Id", device)
		var out struct {
			FavCount int `json:"fav_count"`
		}
		e.send(req, 200, &out)
		if out.FavCount != want {
			t.Fatalf("%s from %s: count %d, want %d", method, device, out.FavCount, want)
		}
	}
	d1, d2 := "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"
	heart("PUT", d1, 1)
	heart("PUT", d1, 1) // a second heart from the same device does not count twice
	heart("PUT", d2, 2)
	heart("DELETE", d1, 1)

	var got Item
	e.do("GET", "/api/v1/items/"+it.ID, "", nil, 200, &got)
	if got.FavCount != 1 {
		t.Fatalf("item fav_count = %d, want 1", got.FavCount)
	}
	e.do("PUT", "/api/v1/items/"+it.ID+"/favorite", "", nil, 400, nil)
}

func TestDeleteOwnAccount(t *testing.T) {
	e := newEnv(t)
	v := e.visitor("leaving@example.com")
	e.do("DELETE", "/api/v1/me", v, map[string]string{"password": "wrong-password"}, 400, nil)
	e.do("DELETE", "/api/v1/me", v, map[string]string{"password": "visitor-pass"}, 204, nil)
	e.do("POST", "/api/v1/auth/login", "", map[string]string{"email": "leaving@example.com", "password": "visitor-pass"}, 401, nil)

	admin := e.staffLogin("admin", "admin-password-123")
	e.do("DELETE", "/api/v1/me", admin, map[string]string{"password": "admin-password-123"}, 403, nil)
}

func TestStoreApplication(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	v := e.visitor("seller@example.com")
	e.warehouse(admin, "alpha") // takes the web address "alpha"

	var app OwnerApplication
	e.do("POST", "/api/v1/me/store-application", v, map[string]string{"store_name": "Grandma's Attic", "note": "vintage dishes"}, 201, &app)
	e.do("POST", "/api/v1/me/store-application", v, map[string]string{"store_name": "Again"}, 409, nil)
	e.do("POST", "/api/v1/me/store-application", admin, map[string]string{"store_name": "X"}, 403, nil)

	var pending []OwnerApplication
	e.do("GET", "/api/v1/platform/store-applications", admin, nil, 200, &pending)
	if len(pending) != 1 || pending[0].VisitorEmail != "seller@example.com" {
		t.Fatalf("pending: %+v", pending)
	}
	e.do("POST", "/api/v1/platform/store-applications/"+app.ID+"/approve", admin, map[string]string{"name": "Grandma's Attic", "slug": "alpha"}, 409, nil)
	e.do("POST", "/api/v1/platform/store-applications/"+app.ID+"/approve", admin, map[string]string{"name": "Grandma's Attic"}, 201, nil)
	e.do("POST", "/api/v1/platform/store-applications/"+app.ID+"/approve", admin, map[string]string{"name": "Again", "slug": "again"}, 404, nil)

	// The old visitor session ends; the same email and password now open the owner account.
	e.do("GET", "/api/v1/auth/me", v, nil, 401, nil)
	var login authResp
	e.do("POST", "/api/v1/auth/login", "", map[string]string{"email": "seller@example.com", "password": "visitor-pass"}, 200, &login)
	if login.User.Role != "owner" || login.User.WarehouseSlug == nil || *login.User.WarehouseSlug != "grandma-s-attic" {
		t.Fatalf("after approval: %+v", login.User)
	}

	// A declined request.
	v2 := e.visitor("maybe@example.com")
	e.do("POST", "/api/v1/me/store-application", v2, map[string]string{"store_name": "Maybe"}, 201, &app)
	e.do("POST", "/api/v1/platform/store-applications/"+app.ID+"/decline", admin, nil, 204, nil)
	var mine OwnerApplication
	e.do("GET", "/api/v1/me/store-application", v2, nil, 200, &mine)
	if mine.Status != "declined" {
		t.Fatalf("declined request: %+v", mine)
	}
}

func TestPostingLimitsAndTrust(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	one, two := 1, 2
	e.do("PUT", "/api/v1/platform/warehouses/"+w.ID+"/limits", admin, map[string]any{"max_active_items": one, "items_per_month": two, "max_active_sales": one, "sales_per_month": two}, 200, nil)

	items := "/api/v1/admin/warehouses/" + w.ID + "/items"
	var first Item
	e.do("POST", items, owner, map[string]any{"name": "Lamp"}, 201, &first)
	e.do("POST", items, owner, map[string]any{"name": "Clock"}, 403, nil) // one item for sale at a time
	var sold Item
	e.do("POST", items, owner, map[string]any{"name": "Cup", "status": "sold"}, 201, &sold)
	e.do("PATCH", items+"/"+sold.ID+"/status", owner, map[string]string{"status": "available"}, 403, nil)
	e.do("POST", items, owner, map[string]any{"name": "Plate", "status": "sold"}, 403, nil) // two new items this month
	e.do("POST", items, admin, map[string]any{"name": "By admin"}, 201, nil)                // the main admin has no limits

	events := "/api/v1/admin/warehouses/" + w.ID + "/events"
	e.do("POST", events, owner, map[string]any{"title": "Sale 1", "starts_at": future(24), "status": "published"}, 201, nil)
	e.do("POST", events, owner, map[string]any{"title": "Sale 2", "starts_at": future(48), "status": "published"}, 403, nil)

	photos := []string{"https://example.com/a.jpg", "https://example.com/b.jpg"}
	e.do("PUT", "/api/v1/platform/warehouses/"+w.ID+"/limits", admin, map[string]any{"max_active_items": one, "items_per_month": two, "max_active_sales": one, "sales_per_month": two, "photos_per_post": one}, 200, nil)
	e.do("PUT", items+"/"+first.ID, owner, map[string]any{"name": "Lamp", "photo_urls": photos}, 403, nil)
	e.do("PUT", items+"/"+first.ID, owner, map[string]any{"name": "Lamp", "photo_urls": photos[:1]}, 200, nil)

	var usage warehouseLimits
	e.do("GET", "/api/v1/admin/warehouses/"+w.ID+"/usage", owner, nil, 200, &usage)
	if usage.Limits.MaxActiveItems != 1 || usage.Used.ItemsMonth != 3 || usage.Defaults.MaxActiveItems != 30 {
		t.Fatalf("usage: %+v", usage)
	}

	// Trusted: badge on its items, and no limits.
	e.do("PATCH", "/api/v1/platform/warehouses/"+w.ID+"/trusted", admin, map[string]bool{"trusted": true}, 200, nil)
	e.do("PATCH", "/api/v1/platform/warehouses/"+w.ID+"/trusted", owner, map[string]bool{"trusted": true}, 403, nil)
	e.do("POST", items, owner, map[string]any{"name": "Clock"}, 201, nil)
	var got Item
	e.do("GET", "/api/v1/items/"+first.ID, "", nil, 200, &got)
	if !got.WarehouseTrusted {
		t.Fatal("item does not show its warehouse as trusted")
	}
}

func TestWarehouseRatings(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	_, owner := e.warehouse(admin, "alpha")
	v1, v2 := e.visitor("r1@example.com"), e.visitor("r2@example.com")
	url := "/api/v1/warehouses/alpha/rating"
	e.do("PUT", url, v1, map[string]int{"stars": 6}, 400, nil)
	e.do("PUT", url, v1, map[string]int{"stars": 2}, 200, nil)
	e.do("PUT", url, v1, map[string]int{"stars": 4}, 200, nil) // changes the same rating
	var r ratingView
	e.do("PUT", url, v2, map[string]int{"stars": 5}, 200, &r)
	if r.Count != 2 || r.Avg != 4.5 || r.Mine == nil || *r.Mine != 5 {
		t.Fatalf("rating: %+v", r)
	}
	e.do("PUT", url, owner, map[string]int{"stars": 5}, 403, nil)
	e.do("PUT", url, "", map[string]int{"stars": 5}, 401, nil)
	var w Warehouse
	e.do("GET", "/api/v1/warehouses/alpha", "", nil, 200, &w)
	if w.RatingCount != 2 {
		t.Fatalf("warehouse rating count = %d", w.RatingCount)
	}
}

func TestDisabledWarehouse(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	var it Item
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Lamp"}, 201, &it)
	e.do("PATCH", "/api/v1/platform/warehouses/"+w.ID+"/active", admin, map[string]bool{"active": false}, 200, nil)

	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Clock"}, 403, nil)
	e.do("GET", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, nil, 200, nil)
	e.do("GET", "/api/v1/items/"+it.ID, "", nil, 404, nil)
	var all []Item
	e.do("GET", "/api/v1/items", "", nil, 200, &all)
	if len(all) != 0 {
		t.Fatalf("a disabled warehouse's items are listed: %+v", all)
	}
	var me userJSON
	e.do("GET", "/api/v1/auth/me", owner, nil, 200, &me)
	if me.WarehouseActive == nil || *me.WarehouseActive {
		t.Fatalf("owner does not see the warehouse as disabled: %+v", me)
	}
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", admin, map[string]any{"name": "By admin"}, 201, nil)
}

func TestOpeningHours(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	url := "/api/v1/admin/warehouses/" + w.ID + "/hours"
	e.do("PUT", url, owner, []map[string]any{{"weekday": 0, "opens": "10:00", "closes": "09:00"}}, 400, nil)
	e.do("PUT", url, owner, []map[string]any{{"weekday": 0, "opens": "09:00", "closes": "13:00"}, {"weekday": 0, "opens": "12:00", "closes": "18:00"}}, 400, nil)
	e.do("PUT", url, owner, []map[string]any{{"weekday": 0, "opens": "16:00", "closes": "19:00"}, {"weekday": 0, "opens": "09:00", "closes": "13:00"}, {"weekday": 5, "opens": "09:00", "closes": "13:00"}}, 200, nil)
	var got []OpenRange
	e.do("GET", "/api/v1/warehouses/alpha/hours", "", nil, 200, &got)
	if len(got) != 3 || got[0].Opens != "09:00" || got[2].Weekday != 5 {
		t.Fatalf("hours: %+v", got)
	}
	var all []WarehouseHours
	e.do("GET", "/api/v1/hours", "", nil, 200, &all)
	if len(all) != 1 || len(all[0].Hours) != 3 {
		t.Fatalf("all hours: %+v", all)
	}
	e.do("PUT", url, owner, []map[string]any{}, 200, nil) // clearing the schedule
	e.do("GET", "/api/v1/hours", "", nil, 200, &all)
	if len(all) != 0 {
		t.Fatalf("cleared warehouse still listed: %+v", all)
	}
}

func TestWarehousePlans(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	url := "/api/v1/platform/warehouses/" + w.ID + "/plan"
	e.do("PATCH", url, admin, map[string]any{"plan": "gold"}, 400, nil)
	e.do("PATCH", url, owner, map[string]any{"plan": "pro"}, 403, nil)
	e.do("PATCH", url, admin, map[string]any{"plan": "basic"}, 200, nil)
	var list []warehousePlan
	e.do("GET", "/api/v1/platform/plans", admin, nil, 200, &list)
	if len(list) != 1 || list[0].Plan == nil || *list[0].Plan != "basic" {
		t.Fatalf("plans: %+v", list)
	}
	e.do("PATCH", url, admin, map[string]any{"plan": nil}, 200, nil)
}

func TestPlanDefsCopyOnMove(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	e.do("PATCH", "/api/v1/platform/warehouses/"+w.ID+"/plan", admin, map[string]any{"plan": "free"}, 200, nil)
	var l warehouseLimits
	e.do("GET", "/api/v1/platform/warehouses/"+w.ID+"/limits", admin, nil, 200, &l)
	if l.Limits.ItemsPerMonth != 5 || l.Limits.PhotosPerPost != 1 || l.AllowHours || l.AllowNotify {
		t.Fatalf("free plan not copied: %+v", l)
	}
	// Free has no opening hours and no updates.
	e.do("PUT", "/api/v1/admin/warehouses/"+w.ID+"/hours", owner, []map[string]any{{"weekday": 0, "opens": "09:00", "closes": "13:00"}}, 403, nil)

	// Raising the plan raises the warehouse; lowering it or a new price does not touch the warehouse.
	e.do("PUT", "/api/v1/platform/plan-defs/free", admin, map[string]any{"periods": []PlanPeriod{{Months: 1, Price: 9}}, "max_active_items": 3, "max_active_sales": 1, "items_per_month": 9, "sales_per_month": 1, "photos_per_post": 2, "max_warehouses": 1, "hours": true, "notify": false, "sales": true, "items": true}, 200, nil)
	e.do("GET", "/api/v1/platform/warehouses/"+w.ID+"/limits", admin, nil, 200, &l)
	if l.Limits.ItemsPerMonth != 9 || l.Limits.MaxActiveItems != 5 || l.Limits.PhotosPerPost != 2 || !l.AllowHours || l.AllowNotify || l.Price == nil || *l.Price != 0 {
		t.Fatalf("plan edit: %+v", l)
	}
	var defs []PlanDef
	e.do("GET", "/api/v1/platform/plan-defs", admin, nil, 200, &defs)
	if len(defs) != 3 || defs[0].ItemsPerMonth != 9 {
		t.Fatalf("plan defs: %+v", defs)
	}
	// The admin can still change one warehouse by hand: it moves to a custom plan with its own price.
	e.do("PUT", "/api/v1/platform/warehouses/"+w.ID+"/limits", admin, map[string]any{"max_active_items": 5, "max_active_sales": 1, "items_per_month": 7, "sales_per_month": 1, "photos_per_post": 2, "allow_hours": true, "allow_notify": false, "price": 15}, 200, &l)
	if l.Limits.ItemsPerMonth != 7 || !l.AllowHours || l.Plan == nil || *l.Plan != "custom" || l.Price == nil || *l.Price != 15 {
		t.Fatalf("manual change: %+v", l)
	}
	e.do("PUT", "/api/v1/admin/warehouses/"+w.ID+"/hours", owner, []map[string]any{{"weekday": 0, "opens": "09:00", "closes": "13:00"}}, 200, nil)
}

func TestPlanWithoutNotifications(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	var item Item
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Blue cups", "category": "tableware"}, 201, &item)
	e.do("PATCH", "/api/v1/platform/warehouses/"+w.ID+"/plan", admin, map[string]any{"plan": "free"}, 200, nil)
	anna := e.visitor("anna@example.com")
	e.do("POST", "/api/v1/requests", anna, map[string]any{"item_id": item.ID, "description": "Still there?"}, 201, nil)
	var n int
	if err := e.pool.QueryRow(ctx, `SELECT count(*) FROM notification_jobs WHERE staff_id IS NOT NULL`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 0 {
		t.Fatalf("free-plan owner got %d notices", n)
	}
	e.do("PATCH", "/api/v1/platform/warehouses/"+w.ID+"/plan", admin, map[string]any{"plan": "basic"}, 200, nil)
	e.do("POST", "/api/v1/requests", anna, map[string]any{"item_id": item.ID, "description": "And now?"}, 201, nil)
	if err := e.pool.QueryRow(ctx, `SELECT count(*) FROM notification_jobs WHERE staff_id IS NOT NULL`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 1 {
		t.Fatalf("basic-plan owner notices = %d, want 1", n)
	}
}

func TestOwnerManyWarehouses(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	admin := e.staffLogin("admin", "admin-password-123")
	w1, owner := e.warehouse(admin, "alpha")
	other, _ := e.warehouse(admin, "beta")

	// A new warehouse starts on Free: one warehouse per owner.
	var fresh Warehouse
	e.do("POST", "/api/v1/platform/warehouses", admin, map[string]string{"name": "Fresh"}, 201, &fresh)
	var fl warehouseLimits
	e.do("GET", "/api/v1/platform/warehouses/"+fresh.ID+"/limits", admin, nil, 200, &fl)
	if fl.Plan == nil || *fl.Plan != "free" || fl.Limits.PhotosPerPost != 1 || fl.AllowHours {
		t.Fatalf("new warehouse: plan %v limits %+v hours %v", fl.Plan, fl.Limits, fl.AllowHours)
	}
	e.do("PATCH", "/api/v1/platform/warehouses/"+w1.ID+"/plan", admin, map[string]any{"plan": "free"}, 200, nil)
	e.do("POST", "/api/v1/me/store-application", owner, map[string]string{"store_name": "Second"}, 403, nil)
	e.do("PATCH", "/api/v1/platform/warehouses/"+w1.ID+"/plan", admin, map[string]any{"plan": "basic"}, 200, nil)
	var l warehouseLimits
	e.do("GET", "/api/v1/platform/warehouses/"+w1.ID+"/limits", admin, nil, 200, &l)
	if l.Limits.MaxWarehouses != 2 || l.Used.Warehouses != 1 {
		t.Fatalf("basic plan limits: %+v used %+v", l.Limits, l.Used)
	}

	var app OwnerApplication
	e.do("POST", "/api/v1/me/store-application", owner, map[string]string{"store_name": "Second", "note": "old lamps"}, 201, &app)
	var mine OwnerApplication
	e.do("GET", "/api/v1/me/store-application", owner, nil, 200, &mine)
	if mine.ID != app.ID {
		t.Fatalf("owner's request: %+v", mine)
	}
	var made struct {
		WarehouseID string `json:"warehouse_id"`
	}
	e.do("POST", "/api/v1/platform/store-applications/"+app.ID+"/approve", admin, map[string]string{"name": "Second"}, 201, &made)

	var me userJSON
	e.do("GET", "/api/v1/auth/me", owner, nil, 200, &me)
	if len(me.Warehouses) != 2 || me.MaxWarehouses != 2 || *me.WarehouseID != w1.ID {
		t.Fatalf("owner after approval: %+v", me)
	}
	// The owner manages both, switches between them, and still cannot touch someone else's.
	e.do("GET", "/api/v1/admin/warehouses/"+made.WarehouseID+"/items", owner, nil, 200, nil)
	e.do("GET", "/api/v1/admin/warehouses/"+other.ID+"/items", owner, nil, 403, nil)
	e.do("PUT", "/api/v1/me/warehouse", owner, map[string]string{"warehouse_id": made.WarehouseID}, 200, &me)
	if *me.WarehouseID != made.WarehouseID {
		t.Fatalf("switch: %+v", me)
	}
	e.do("PUT", "/api/v1/me/warehouse", owner, map[string]string{"warehouse_id": other.ID}, 403, nil)
	// At the limit now.
	e.do("POST", "/api/v1/me/store-application", owner, map[string]string{"store_name": "Third"}, 403, nil)

	// Questions about the first warehouse still reach the owner.
	var item Item
	e.do("POST", "/api/v1/admin/warehouses/"+w1.ID+"/items", owner, map[string]any{"name": "Blue cups", "category": "tableware"}, 201, &item)
	e.do("POST", "/api/v1/requests", e.visitor("anna@example.com"), map[string]any{"item_id": item.ID, "description": "Still there?"}, 201, nil)
	var n int
	if err := e.pool.QueryRow(ctx, `SELECT count(*) FROM notification_jobs WHERE staff_id=$1`, me.ID).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n < 1 {
		t.Fatal("owner was not told about a question on their first warehouse")
	}

	// A plan's warehouse limit is configurable.
	var defs []PlanDef
	e.do("GET", "/api/v1/platform/plan-defs", admin, nil, 200, &defs)
	if defs[0].Key != "free" || defs[0].MaxWarehouses != 1 || defs[2].MaxWarehouses != 5 {
		t.Fatalf("plan defs: %+v", defs)
	}
}

func TestAdminLinksOwnerWarehouses(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w1, owner := e.warehouse(admin, "alpha")
	w2, _ := e.warehouse(admin, "beta")
	var me userJSON
	e.do("GET", "/api/v1/auth/me", owner, nil, 200, &me)

	var acc staffAccount
	e.do("DELETE", "/api/v1/platform/staff/"+me.ID+"/warehouses/"+w1.ID, admin, nil, 400, nil) // keeps at least one
	e.do("PATCH", "/api/v1/platform/warehouses/"+w1.ID+"/plan", admin, map[string]any{"plan": "free"}, 200, nil)
	e.do("POST", "/api/v1/platform/staff/"+me.ID+"/warehouses", admin, map[string]string{"warehouse_id": w2.ID}, 403, nil) // free: one warehouse
	e.do("PATCH", "/api/v1/platform/warehouses/"+w1.ID+"/plan", admin, map[string]any{"plan": "pro"}, 200, nil)
	e.do("POST", "/api/v1/platform/staff/"+me.ID+"/warehouses", admin, map[string]string{"warehouse_id": w2.ID}, 200, &acc)
	if len(acc.Warehouses) != 2 {
		t.Fatalf("after add: %+v", acc)
	}
	e.do("POST", "/api/v1/platform/staff/"+me.ID+"/warehouses", owner, map[string]string{"warehouse_id": w2.ID}, 403, nil)
	e.do("GET", "/api/v1/admin/warehouses/"+w2.ID+"/items", owner, nil, 200, nil)

	// Taking away the warehouse they work on moves them to the other one.
	e.do("DELETE", "/api/v1/platform/staff/"+me.ID+"/warehouses/"+w1.ID, admin, nil, 200, &acc)
	if len(acc.Warehouses) != 1 || acc.WarehouseID == nil || *acc.WarehouseID != w2.ID {
		t.Fatalf("after remove: %+v", acc)
	}
	e.do("GET", "/api/v1/admin/warehouses/"+w1.ID+"/items", owner, nil, 403, nil)
}

func TestWarehouseLogo(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	body := map[string]any{"name": "Alpha", "logo_url": "https://example.com/logo.png"}
	var got Warehouse
	e.do("PUT", "/api/v1/admin/warehouses/"+w.ID, owner, body, 200, &got)
	if got.LogoURL != "https://example.com/logo.png" {
		t.Fatalf("logo: %+v", got)
	}
	var adminView struct {
		LogoURL string `json:"logo_url"`
	}
	e.do("GET", "/api/v1/admin/warehouses/"+w.ID, owner, nil, 200, &adminView)
	if adminView.LogoURL != got.LogoURL {
		t.Fatalf("admin view has no logo: %+v", adminView)
	}
	e.do("PUT", "/api/v1/admin/warehouses/"+w.ID, owner, map[string]any{"name": "Alpha 2"}, 200, &got) // omitted: kept
	if got.LogoURL == "" {
		t.Fatal("logo dropped when not sent")
	}
	e.do("PUT", "/api/v1/admin/warehouses/"+w.ID, owner, map[string]any{"name": "Alpha", "logo_url": ""}, 200, &got)
	if got.LogoURL != "" {
		t.Fatalf("logo not removed: %+v", got)
	}
}

func TestNotificationSettings(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	var list []notifySetting
	e.do("GET", "/api/v1/platform/notifications", admin, nil, 200, &list)
	if len(list) != len(notifyKinds) || list[0].Kind != "new_sale" || !list[0].Enabled || list[1].Kind != "new_item" || list[1].Enabled {
		t.Fatalf("defaults: %+v", list)
	}
	e.do("PUT", "/api/v1/platform/notifications/new_sale", admin, map[string]any{"enabled": false}, 200, nil)
	e.do("PUT", "/api/v1/platform/notifications/nope", admin, map[string]any{"enabled": false}, 404, nil)
	if e.srv.notifyOn(context.Background(), "new_sale") {
		t.Fatal("new_sale still on")
	}
	_, owner := e.warehouse(admin, "alpha")
	e.do("GET", "/api/v1/platform/notifications", owner, nil, 403, nil)
}

func TestMyNotificationPrefs(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	v := e.visitor("v@example.com")
	var mine []myNotifySetting
	e.do("GET", "/api/v1/me/notifications", v, nil, 200, &mine)
	if len(mine) != 4 || mine[0].Kind != "new_sale" || !mine[0].Enabled || mine[1].SiteEnabled {
		t.Fatalf("visitor defaults: %+v", mine)
	}
	e.do("PUT", "/api/v1/me/notifications/new_request", v, map[string]any{"enabled": false}, 404, nil) // not a visitor kind
	e.do("PUT", "/api/v1/me/notifications/request_reply", v, map[string]any{"enabled": false}, 204, nil)
	e.do("GET", "/api/v1/me/notifications", v, nil, 200, &mine)
	if mine[2].Enabled {
		t.Fatalf("not saved: %+v", mine)
	}
	// The switched-off kind is not queued for that visitor; the device test still is.
	var vid string
	if err := e.pool.QueryRow(context.Background(), `SELECT id::text FROM visitors WHERE email='v@example.com'`).Scan(&vid); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if err := e.srv.enqueue(ctx, "request_reply", []string{vid}, pushPayload{}); err != nil {
		t.Fatal(err)
	}
	if err := e.srv.enqueue(ctx, "", []string{vid}, pushPayload{}); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := e.pool.QueryRow(ctx, `SELECT count(*) FROM notification_jobs WHERE visitor_id=$1`, vid).Scan(&n); err != nil || n != 1 {
		t.Fatalf("jobs %d %v", n, err)
	}
	var staff []myNotifySetting
	e.do("GET", "/api/v1/me/notifications", admin, nil, 200, &staff)
	// The main admin is also a visitor and may own warehouses: admin, owner and visitor switches, in that order.
	if len(staff) != 8 || staff[0].Kind != "warehouse_request" || staff[0].Group != "admin" || staff[5].Group != "visitor" {
		t.Fatalf("admin kinds: %+v", staff)
	}
	e.do("PUT", "/api/v1/me/notifications/warehouse_request", admin, map[string]any{"enabled": false}, 204, nil)
}

func TestStandingSaleWithoutTime(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "standing")
	// The Free plan always asks for dates; a paid plan may leave them out.
	e.do("PATCH", "/api/v1/platform/warehouses/"+w.ID+"/plan", admin, map[string]any{"plan": "free"}, 200, nil)
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/events", owner, map[string]any{"title": "Everything must go"}, 400, nil)
	e.do("PATCH", "/api/v1/platform/warehouses/"+w.ID+"/plan", admin, map[string]any{"plan": "basic"}, 200, nil)
	var sale Event
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/events", owner, map[string]any{"title": "Everything must go", "status": "published"}, 201, &sale)
	if sale.StartsAt != nil {
		t.Fatalf("standing sale got a time: %+v", sale)
	}
	// An end time alone makes no sense.
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/events", owner, map[string]any{"title": "x", "ends_at": future(4)}, 400, nil)
	var list []Event
	e.do("GET", "/api/v1/warehouses/standing/events", "", nil, 200, &list)
	if len(list) != 1 || list[0].ID != sale.ID {
		t.Fatalf("standing sale not listed: %+v", list)
	}
}

func TestAdminLocksAccounts(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "lockwh")
	_ = w
	vis := e.visitor("lockme@example.com")
	var visitors []visitorAccount
	e.do("GET", "/api/v1/platform/visitors", admin, nil, 200, &visitors)
	if len(visitors) != 1 || visitors[0].Email != "lockme@example.com" {
		t.Fatalf("visitors: %+v", visitors)
	}
	e.do("GET", "/api/v1/platform/visitors", owner, nil, 403, nil)

	// Locking cuts the live session and blocks sign-in; unlocking restores both.
	e.do("PATCH", "/api/v1/platform/visitors/"+visitors[0].ID+"/locked", admin, map[string]bool{"locked": true}, 204, nil)
	e.do("GET", "/api/v1/auth/me", vis, nil, 401, nil)
	e.do("POST", "/api/v1/auth/login", "", map[string]string{"email": "lockme@example.com", "password": "visitor-pass"}, 403, nil)
	e.do("PATCH", "/api/v1/platform/visitors/"+visitors[0].ID+"/locked", admin, map[string]bool{"locked": false}, 204, nil)
	e.do("GET", "/api/v1/auth/me", vis, nil, 200, nil)

	var staff []staffAccount
	e.do("GET", "/api/v1/platform/staff", admin, nil, 200, &staff)
	var ownerID, adminID string
	for i := range staff {
		if staff[i].Email == "lockwh-owner@example.com" {
			ownerID = staff[i].ID
		}
		if staff[i].Email == "admin" {
			adminID = staff[i].ID
		}
	}
	e.do("PATCH", "/api/v1/platform/staff/"+ownerID+"/locked", admin, map[string]bool{"locked": true}, 204, nil)
	e.do("GET", "/api/v1/admin/warehouses/"+w.ID+"/usage", owner, nil, 401, nil)
	e.do("POST", "/api/v1/auth/login", "", map[string]string{"email": "lockwh-owner@example.com", "password": "owner-password"}, 403, nil)
	e.do("PATCH", "/api/v1/platform/staff/"+adminID+"/locked", admin, map[string]bool{"locked": true}, 400, nil)
}

func TestItemSiteDiscount(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "disc")
	var it Item
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Teapot", "price": 100, "site_discount": 15}, 201, &it)
	var pub Item
	e.do("GET", "/api/v1/items/"+it.ID, "", nil, 200, &pub)
	if pub.SiteDiscount != 15 {
		t.Fatalf("site discount not public: %+v", pub)
	}
	e.do("PUT", "/api/v1/admin/warehouses/"+w.ID+"/items/"+it.ID, owner, map[string]any{"name": "Teapot", "site_discount": 95}, 400, nil)
	e.do("PUT", "/api/v1/admin/warehouses/"+w.ID+"/items/"+it.ID, owner, map[string]any{"name": "Teapot", "site_discount": 0}, 200, nil)
}

func TestDiscountUsed(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "used")
	var it, plain Item
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Vase", "site_discount": 10}, 201, &it)
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Cup"}, 201, &plain)
	vis := e.visitor("used@example.com")
	var r struct {
		DiscountUses int `json:"discount_uses"`
	}
	e.do("POST", "/api/v1/items/"+it.ID+"/discount-used", vis, nil, 200, &r)
	e.do("POST", "/api/v1/items/"+it.ID+"/discount-used", vis, nil, 200, &r)
	if r.DiscountUses != 1 {
		t.Fatalf("a visitor counts once: %d", r.DiscountUses)
	}
	e.do("POST", "/api/v1/items/"+it.ID+"/discount-used", "", nil, 200, &r)
	if r.DiscountUses != 2 {
		t.Fatalf("anonymous use not counted: %d", r.DiscountUses)
	}
	e.do("POST", "/api/v1/items/"+plain.ID+"/discount-used", vis, nil, 404, nil)
	var got Item
	e.do("GET", "/api/v1/items/"+it.ID, "", nil, 200, &got)
	if got.DiscountUses != 2 {
		t.Fatalf("item uses: %d", got.DiscountUses)
	}
}

func TestOverviewMonthlySales(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, _ := e.warehouse(admin, "monthly")
	wid := w.ID
	for _, price := range []float64{40, 25} {
		var it struct {
			ID string `json:"id"`
		}
		e.do("POST", "/api/v1/admin/warehouses/"+wid+"/items", admin, map[string]any{"name": "Cup", "price": price, "currency": "ILS"}, 201, &it)
		e.do("PATCH", "/api/v1/admin/warehouses/"+wid+"/items/"+it.ID+"/status", admin, map[string]any{"status": "sold"}, 200, nil)
	}
	var ov struct {
		Monthly []struct {
			Month string  `json:"month"`
			Count int     `json:"count"`
			Total float64 `json:"total"`
		} `json:"monthly_sales"`
	}
	e.do("GET", "/api/v1/admin/warehouses/"+wid, admin, nil, 200, &ov)
	if len(ov.Monthly) != 1 || ov.Monthly[0].Count != 2 || ov.Monthly[0].Total != 65 {
		t.Fatalf("monthly sales = %+v", ov.Monthly)
	}
}

func TestPromotionsPutTargetsFirst(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "promo")
	var older, newer Item
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Old chair"}, 201, &older)
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "New lamp"}, 201, &newer)
	var list []Item
	e.do("GET", "/api/v1/items", "", nil, 200, &list)
	if list[0].ID != newer.ID {
		t.Fatalf("newest first expected before promotion")
	}
	now := time.Now()
	body := map[string]any{"kind": "item", "target_id": older.ID,
		"starts_at": now.Add(-time.Hour).Format(time.RFC3339), "ends_at": now.Add(time.Hour).Format(time.RFC3339)}
	e.do("POST", "/api/v1/platform/promotions", owner, body, 403, nil)
	var p Promotion
	e.do("POST", "/api/v1/platform/promotions", admin, body, 201, &p)
	if p.TargetName != "Old chair" || p.WarehouseName == "" {
		t.Fatalf("promotion = %+v", p)
	}
	e.do("GET", "/api/v1/items", "", nil, 200, &list)
	if list[0].ID != older.ID {
		t.Fatalf("promoted item not first")
	}
	// Ended promotions no longer count.
	body["starts_at"] = now.Add(-2 * time.Hour).Format(time.RFC3339)
	body["ends_at"] = now.Add(-time.Hour).Format(time.RFC3339)
	e.do("PUT", "/api/v1/platform/promotions/"+p.ID, admin, body, 200, nil)
	e.do("GET", "/api/v1/items", "", nil, 200, &list)
	if list[0].ID != newer.ID {
		t.Fatalf("ended promotion still first")
	}
	body["ends_at"] = body["starts_at"]
	e.do("PUT", "/api/v1/platform/promotions/"+p.ID, admin, body, 400, nil)
	e.do("DELETE", "/api/v1/platform/promotions/"+p.ID, admin, nil, 204, nil)
}

func TestSharePageHasPreview(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "share")
	var it Item
	e.do("POST", "/api/v1/admin/warehouses/"+w.ID+"/items", owner, map[string]any{"name": "Brass <bowl>", "description": "Hand made", "price": 40, "photo_urls": []string{"https://img.example/a.jpg"}}, 201, &it)
	req := httptest.NewRequest("GET", "/share/item/"+it.ID, nil)
	res, err := e.app.Test(req, -1)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	page := string(body)
	for _, want := range []string{`og:image" content="https://img.example/a.jpg"`, `Brass &lt;bowl&gt; · 40 ₪`, `Hand made`, `/#/item/` + it.ID} {
		if !strings.Contains(page, want) {
			t.Fatalf("share page missing %q:\n%s", want, page)
		}
	}
}

func TestCollectionsFilterByCategory(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	lamps, ownerL := e.warehouse(admin, "lamps")
	chairs, ownerC := e.warehouse(admin, "chairs")
	e.do("POST", "/api/v1/admin/warehouses/"+lamps.ID+"/items", ownerL, map[string]any{"name": "Brass lamp", "category": "lighting"}, 201, nil)
	e.do("POST", "/api/v1/admin/warehouses/"+chairs.ID+"/items", ownerC, map[string]any{"name": "Oak chair", "category": "furniture"}, 201, nil)
	e.do("POST", "/api/v1/admin/warehouses/"+chairs.ID+"/items", ownerC, map[string]any{"name": "Car", "category": "cars"}, 400, nil)

	var cols []Collection
	e.do("GET", "/api/v1/collections", "", nil, 200, &cols)
	if len(cols) != 6 || cols[0].Slug != "furniture" || cols[0].NameEn != "Furniture" {
		t.Fatalf("seeded categories = %+v", cols)
	}
	var items []Item
	e.do("GET", "/api/v1/items?cats=lighting", "", nil, 200, &items)
	if len(items) != 1 || items[0].Name != "Brass lamp" {
		t.Fatalf("filtered items = %+v", items)
	}
	var whs []Warehouse
	e.do("GET", "/api/v1/warehouses?cats=lighting", "", nil, 200, &whs)
	if len(whs) != 1 || whs[0].ID != lamps.ID {
		t.Fatalf("filtered warehouses = %+v", whs)
	}

	// A new category can be posted into; only the main admin manages them.
	body := map[string]any{"name": "ספרים", "name_en": "Books", "slug": "books", "color": "#2a6f97", "active": true}
	e.do("POST", "/api/v1/platform/collections", ownerL, body, 403, nil)
	var books Collection
	e.do("POST", "/api/v1/platform/collections", admin, body, 201, &books)
	e.do("POST", "/api/v1/platform/collections", admin, body, 409, nil)
	e.do("POST", "/api/v1/admin/warehouses/"+lamps.ID+"/items", ownerL, map[string]any{"name": "Old atlas", "category": "books"}, 201, nil)

	// Renaming the link moves the items; deleting leaves them without a category.
	body["slug"] = "old-books"
	e.do("PUT", "/api/v1/platform/collections/"+books.ID, admin, body, 200, nil)
	e.do("GET", "/api/v1/items?cats=old-books", "", nil, 200, &items)
	if len(items) != 1 {
		t.Fatalf("items did not follow the renamed category")
	}
	e.do("DELETE", "/api/v1/platform/collections/"+books.ID, admin, nil, 204, nil)
	e.do("GET", "/api/v1/items?cats=unspecified", "", nil, 200, &items)
	if len(items) != 1 || items[0].Name != "Old atlas" {
		t.Fatalf("deleted category's items = %+v", items)
	}
}

func TestPlatformDashboard(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	busy, owner := e.warehouse(admin, "busy")
	quiet, _ := e.warehouse(admin, "quiet")
	e.do("POST", "/api/v1/admin/warehouses/"+busy.ID+"/items", owner, map[string]any{"name": "Lamp"}, 201, nil)
	e.do("GET", "/api/v1/platform/dashboard", owner, nil, 403, nil)
	var d Dashboard
	e.do("GET", "/api/v1/platform/dashboard", admin, nil, 200, &d)
	rows := d.Warehouses
	if d.QuietDays != 30 {
		t.Fatalf("quiet days = %d", d.QuietDays)
	}
	if len(rows) != 2 || rows[0].ID != busy.ID || rows[0].ItemsAvailable != 1 || rows[0].LastPostAt == nil {
		t.Fatalf("dashboard = %+v", rows)
	}
	if rows[1].ID != quiet.ID || rows[1].LastPostAt != nil {
		t.Fatalf("quiet warehouse = %+v", rows[1])
	}
	e.do("PUT", "/api/v1/platform/dashboard/quiet-days", owner, map[string]any{"days": 14}, 403, nil)
	e.do("PUT", "/api/v1/platform/dashboard/quiet-days", admin, map[string]any{"days": 0}, 400, nil)
	e.do("PUT", "/api/v1/platform/dashboard/quiet-days", admin, map[string]any{"days": 14}, 200, nil)
	e.do("GET", "/api/v1/platform/dashboard", admin, nil, 200, &d)
	if d.QuietDays != 14 {
		t.Fatalf("quiet days not saved: %d", d.QuietDays)
	}
}

// jobs counts the queued pushes of one staff account that open url.
func (e *env) jobs(email, url string) int {
	e.t.Helper()
	var n int
	if err := e.pool.QueryRow(context.Background(), `SELECT count(*) FROM notification_jobs j JOIN staff_accounts s ON s.id=j.staff_id
		WHERE s.username=$1 AND j.payload->>'url'=$2`, email, url).Scan(&n); err != nil {
		e.t.Fatal(err)
	}
	return n
}

func TestQuotaRequests(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	ask := "/api/v1/admin/warehouses/" + w.ID + "/plan-request"
	usage := "/api/v1/admin/warehouses/" + w.ID + "/usage"
	limits := "/api/v1/platform/warehouses/" + w.ID + "/limits"

	var u warehouseLimits
	e.do("GET", usage, owner, nil, 200, &u)
	if u.Business || u.Request != nil || u.Offers == nil || len(u.Offers) != 0 {
		t.Fatalf("usage with business off: %+v", u)
	}
	e.do("POST", ask, admin, map[string]any{"kind": "quota"}, 403, nil)
	e.do("POST", ask, owner, map[string]any{"kind": "custom"}, 400, nil)
	e.do("POST", ask, owner, map[string]any{"kind": "plan", "plan": "pro", "months": 1}, 400, nil)
	e.do("POST", ask, owner, map[string]any{"kind": "quota", "limit_key": "nope"}, 400, nil)

	var r PlanRequest
	e.do("POST", ask, owner, map[string]any{"kind": "quota", "limit_key": "items_per_month", "note": " more please "}, 201, &r)
	if r.Status != "pending" || r.Note != "more please" || r.LimitKey != "items_per_month" || r.WarehouseSlug != "alpha" || r.Plan != nil || r.Price != nil {
		t.Fatalf("request: %+v", r)
	}
	e.do("POST", ask, owner, map[string]any{"kind": "quota"}, 409, nil)
	if n := e.jobs("admin", "/#/admin?tab=warehouses"); n != 1 {
		t.Fatalf("admin pushes = %d", n)
	}
	var list []PlanRequest
	e.do("GET", "/api/v1/platform/plan-requests", owner, nil, 403, nil)
	e.do("GET", "/api/v1/platform/plan-requests", admin, nil, 200, &list)
	if len(list) != 1 || list[0].ID != r.ID {
		t.Fatalf("pending: %+v", list)
	}
	one := "/api/v1/platform/plan-requests/" + r.ID
	e.do("POST", one+"/approve", admin, nil, 400, nil) // answered by setting limits, not approved
	e.do("POST", one+"/decline", admin, nil, 204, nil)
	e.do("POST", one+"/decline", admin, nil, 404, nil)
	e.do("GET", usage, owner, nil, 200, &u)
	if u.Request == nil || u.Request.Status != "declined" || u.Request.DecidedAt == nil {
		t.Fatalf("declined: %+v", u.Request)
	}

	// Saving the warehouse's limits closes the waiting request.
	e.do("POST", ask, owner, map[string]any{"kind": "quota"}, 201, &r)
	e.do("PUT", limits, admin, map[string]any{"items_per_month": 500}, 200, &u)
	if u.Request != nil {
		t.Fatalf("after limits save: %+v", u.Request)
	}
	var status string
	if err := e.pool.QueryRow(context.Background(), `SELECT status FROM plan_requests WHERE id=$1`, r.ID).Scan(&status); err != nil || status != "approved" {
		t.Fatalf("status %q %v", status, err)
	}
	if n := e.jobs("alpha-owner@example.com", "/#/admin"); n != 2 {
		t.Fatalf("owner pushes = %d, want 2", n)
	}

	e.do("PATCH", "/api/v1/platform/warehouses/"+w.ID+"/trusted", admin, map[string]bool{"trusted": true}, 200, nil)
	e.do("POST", ask, owner, map[string]any{"kind": "quota"}, 403, nil)
}

func TestPlanUpgradeRequests(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	plan := "/api/v1/platform/warehouses/" + w.ID + "/plan"
	e.do("PATCH", plan, admin, map[string]any{"plan": "free"}, 200, nil)
	ask := "/api/v1/admin/warehouses/" + w.ID + "/plan-request"
	usage := "/api/v1/admin/warehouses/" + w.ID + "/usage"

	var b struct {
		Business bool `json:"business"`
	}
	e.do("PUT", "/api/v1/platform/business", owner, map[string]bool{"business": true}, 403, nil)
	e.do("PUT", "/api/v1/platform/business", admin, map[string]bool{"business": true}, 200, &b)
	e.do("GET", "/api/v1/platform/business", admin, nil, 200, &b)
	if !b.Business {
		t.Fatal("business not on")
	}

	// Periods: at least one; the plan's price follows the 1-month one, else the shortest.
	var defs []PlanDef
	e.do("GET", "/api/v1/platform/plan-defs", admin, nil, 200, &defs)
	if len(defs[1].Periods) != 1 || defs[1].Periods[0] != (PlanPeriod{Months: 1, Price: 29}) {
		t.Fatalf("seeded periods: %+v", defs[1])
	}
	pro := defs[2]
	def := "/api/v1/platform/plan-defs/pro"
	pro.Periods = []PlanPeriod{}
	e.do("PUT", def, admin, pro, 400, nil)
	pro.Periods = []PlanPeriod{{Months: 2, Price: 1}}
	e.do("PUT", def, admin, pro, 400, nil)
	pro.Periods = []PlanPeriod{{Months: 12, Price: 600}, {Months: 3, Price: 210}}
	var saved PlanDef
	e.do("PUT", def, admin, pro, 200, &saved)
	e.do("GET", "/api/v1/platform/plan-defs", admin, nil, 200, &defs)
	if saved.Price != 70 || defs[2].Price != 70 || len(defs[2].Periods) != 2 || defs[2].Periods[0].Months != 3 {
		t.Fatalf("saved periods: %+v", defs[2])
	}

	var u warehouseLimits
	e.do("GET", usage, owner, nil, 200, &u)
	if !u.Business || len(u.Offers) != 2 || u.Offers[0].Key != "basic" || u.Offers[1].Key != "pro" || u.PlanUntil != nil {
		t.Fatalf("offers on free: %+v", u)
	}
	e.do("POST", ask, owner, map[string]any{"kind": "quota"}, 400, nil)
	e.do("POST", ask, owner, map[string]any{"kind": "plan", "plan": "free", "months": 1}, 400, nil)
	e.do("POST", ask, owner, map[string]any{"kind": "plan", "plan": "pro", "months": 1}, 400, nil)

	var r PlanRequest
	e.do("POST", ask, owner, map[string]any{"kind": "plan", "plan": "pro", "months": 12}, 201, &r)
	if r.Plan == nil || *r.Plan != "pro" || r.Months == nil || *r.Months != 12 || r.Price == nil || *r.Price != 600 {
		t.Fatalf("request: %+v", r)
	}
	// Saving limits leaves a plan request waiting.
	e.do("PUT", "/api/v1/platform/warehouses/"+w.ID+"/limits", admin, map[string]any{"items_per_month": 6}, 200, &u)
	if u.Request == nil || u.Request.Status != "pending" {
		t.Fatalf("plan request after limits save: %+v", u.Request)
	}
	one := "/api/v1/platform/plan-requests/" + r.ID
	e.do("POST", one+"/approve", owner, nil, 403, nil)
	e.do("POST", one+"/approve", admin, nil, 204, nil)
	e.do("POST", one+"/approve", admin, nil, 404, nil)
	e.do("POST", one+"/decline", admin, nil, 404, nil)
	e.do("GET", usage, owner, nil, 200, &u)
	if u.Plan == nil || *u.Plan != "pro" || u.Price == nil || *u.Price != 50 || u.Limits.ItemsPerMonth != 150 || u.Request != nil || len(u.Offers) != 0 {
		t.Fatalf("after approval: %+v", u)
	}
	if u.PlanMonths == nil || *u.PlanMonths != 12 || u.PlanUntil == nil || u.PlanUntil.Before(time.Now().AddDate(0, 11, 0)) {
		t.Fatalf("period: %v %v", u.PlanMonths, u.PlanUntil)
	}
	if n := e.jobs("alpha-owner@example.com", "/#/admin"); n != 1 {
		t.Fatalf("owner pushes = %d, want 1", n)
	}

	// Moving the plan by hand ends the period; a custom plan is offered every paid plan.
	e.do("PATCH", plan, admin, map[string]any{"plan": "custom"}, 200, nil)
	e.do("GET", usage, owner, nil, 200, &u)
	if u.PlanMonths != nil || u.PlanUntil != nil || len(u.Offers) != 2 {
		t.Fatalf("after manual move: %+v", u)
	}
	e.do("POST", ask, owner, map[string]any{"kind": "custom", "note": "a bigger one"}, 201, &r)
	e.do("PUT", "/api/v1/platform/warehouses/"+w.ID+"/limits", admin, map[string]any{"items_per_month": 900}, 200, &u)
	if u.Request != nil {
		t.Fatalf("custom request after limits save: %+v", u.Request)
	}
}

func TestDeclineReasonAndHistory(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	url := "/api/v1/admin/warehouses/" + w.ID
	var list []PlanRequest
	ask := func() string {
		var r PlanRequest
		e.do("POST", url+"/plan-request", owner, map[string]any{"kind": "quota"}, 201, &r)
		return "/api/v1/platform/plan-requests/" + r.ID + "/decline"
	}
	var usage warehouseLimits
	// A reason that is not to be sent stays with the main admin.
	e.do("POST", ask(), admin, map[string]any{"reason": "private note"}, 204, nil)
	e.do("GET", url+"/usage", owner, nil, 200, &usage)
	if usage.Request == nil || usage.Request.DeclineReason != "" {
		t.Fatalf("unsent reason reached the owner: %+v", usage.Request)
	}
	e.do("POST", ask(), admin, map[string]any{"reason": "too soon", "send_reason": true}, 204, nil)
	e.do("GET", url+"/usage", owner, nil, 200, &usage)
	if usage.Request == nil || usage.Request.DeclineReason != "too soon" {
		t.Fatalf("sent reason: %+v", usage.Request)
	}
	e.do("GET", "/api/v1/platform/plan-requests?decided=1", admin, nil, 200, &list)
	if len(list) != 2 || list[0].DeclineReason != "too soon" || list[1].DeclineReason != "private note" || list[1].ReasonSent {
		t.Fatalf("history: %+v", list)
	}
	e.do("GET", "/api/v1/platform/plan-requests", admin, nil, 200, &list)
	if len(list) != 0 {
		t.Fatalf("waiting: %+v", list)
	}
}

func TestSalesAndItemsPerPlan(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	w, owner := e.warehouse(admin, "alpha")
	url := "/api/v1/admin/warehouses/" + w.ID
	sale := map[string]any{"title": "Yard", "status": "published", "starts_at": future(48)}
	e.do("PUT", "/api/v1/platform/warehouses/"+w.ID+"/limits", admin, map[string]any{"allow_sales": false, "allow_items": false}, 200, nil)
	e.do("POST", url+"/events", owner, sale, 403, nil)
	e.do("POST", url+"/items", owner, map[string]any{"name": "Clock"}, 403, nil)
	e.do("PATCH", "/api/v1/platform/warehouses/"+w.ID+"/plan", admin, map[string]any{"plan": "basic"}, 200, nil)
	e.do("POST", url+"/items", owner, map[string]any{"name": "Clock"}, 201, nil)
}

func TestUserItems(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	seller := e.visitor("seller@example.com")
	buyer := e.visitor("buyer@example.com")
	lamp := map[string]any{"name": "Lamp", "price": 20}

	e.do("POST", "/api/v1/me/items", seller, lamp, 403, nil) // switched off
	e.do("PUT", "/api/v1/platform/user_items", admin, map[string]bool{"user_items": true}, 200, nil)
	var it Item
	e.do("POST", "/api/v1/me/items", seller, lamp, 201, &it)
	if it.Approval != "pending" {
		t.Fatalf("approval = %q", it.Approval)
	}

	// Waiting: nowhere public, and the seller warehouse is in no warehouse list.
	var list []Item
	e.do("GET", "/api/v1/items", "", nil, 200, &list)
	if len(list) != 0 {
		t.Fatalf("pending item is public: %+v", list)
	}
	e.do("GET", "/api/v1/items/"+it.ID, "", nil, 404, nil)
	e.do("POST", "/api/v1/requests", buyer, map[string]any{"item_id": it.ID, "description": "?"}, 404, nil)
	var stores []Warehouse
	e.do("GET", "/api/v1/warehouses", "", nil, 200, &stores)
	e.do("GET", "/api/v1/platform/warehouses", admin, nil, 200, &stores)
	if len(stores) != 0 {
		t.Fatalf("seller warehouse is listed: %+v", stores)
	}

	var waiting []Item
	e.do("GET", "/api/v1/platform/pending-items", admin, nil, 200, &waiting)
	if len(waiting) != 1 {
		t.Fatalf("waiting = %+v", waiting)
	}
	e.do("POST", "/api/v1/platform/pending-items/"+it.ID+"/approve", admin, nil, 204, nil)
	e.do("GET", "/api/v1/items/"+it.ID, "", nil, 200, nil)

	// A question reaches the seller, who answers; another user cannot.
	var q ItemRequest
	e.do("POST", "/api/v1/requests", buyer, map[string]any{"item_id": it.ID, "description": "Does it work?"}, 201, &q)
	e.do("PUT", "/api/v1/me/items/questions/"+q.ID+"/reply", buyer, map[string]any{"message": "yes"}, 404, nil)
	e.do("PUT", "/api/v1/me/items/questions/"+q.ID+"/reply", seller, map[string]any{"message": "Yes"}, 200, nil)
	var mine myItems
	e.do("GET", "/api/v1/me/items", seller, nil, 200, &mine)
	if len(mine.Items) != 1 || len(mine.Questions) != 1 || len(mine.Questions[0].Replies) != 1 {
		t.Fatalf("mine = %+v", mine)
	}

	// A price change stays live, a new name waits again; a decline shows its reason only when sent.
	lamp["price"] = 15
	e.do("PUT", "/api/v1/me/items/"+it.ID, seller, lamp, 200, &it)
	if it.Approval != "approved" {
		t.Fatalf("after price change: %q", it.Approval)
	}
	lamp["name"] = "Brass lamp"
	e.do("PUT", "/api/v1/me/items/"+it.ID, seller, lamp, 200, &it)
	if it.Approval != "pending" {
		t.Fatalf("after rename: %q", it.Approval)
	}
	e.do("POST", "/api/v1/platform/pending-items/"+it.ID+"/decline", admin, map[string]any{"reason": "No photo", "send_reason": true}, 204, nil)
	e.do("GET", "/api/v1/me/items", seller, nil, 200, &mine)
	if mine.Items[0].Approval != "declined" || mine.Items[0].DeclineReason != "No photo" {
		t.Fatalf("declined = %+v", mine.Items[0])
	}
	e.do("GET", "/api/v1/items/"+it.ID, "", nil, 404, nil)
	e.do("DELETE", "/api/v1/me/items/"+it.ID, buyer, nil, 404, nil)
	e.do("DELETE", "/api/v1/me/items/"+it.ID, seller, nil, 204, nil)
}
