package httpapi

import (
	"testing"
	"time"
)

func TestTrialBlocksFreeWarehouse(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	wh, owner := e.warehouse(admin, "trial")
	e.do("PATCH", "/api/v1/platform/warehouses/"+wh.ID+"/plan", admin, map[string]any{"plan": "free"}, 200, nil)
	base := "/api/v1/admin/warehouses/" + wh.ID

	var trials []trial
	e.do("GET", "/api/v1/platform/trials", admin, nil, 200, &trials)
	want := time.Now().AddDate(0, 0, 30)
	if len(trials) != 1 || trials[0].Blocked || trials[0].Ends < want.AddDate(0, 0, -1).Format("2006-01-02") {
		t.Fatalf("new trial: %+v", trials)
	}

	var item, sale struct{ ID string }
	e.do("POST", base+"/items", owner, map[string]any{"name": "Lamp", "category": "furniture"}, 201, &item)
	e.do("POST", base+"/events", owner, map[string]any{"title": "Sale", "starts_at": future(24), "status": "published", "address": "Main 1"}, 201, &sale)
	visitor := e.visitor("v@example.com")

	// seen checks every place visitors meet the warehouse's content.
	seen := func(open bool) {
		t.Helper()
		status, n := 404, 0
		if open {
			status, n = 200, 1
		}
		for _, path := range []string{"/api/v1/items", "/api/v1/warehouses/trial/items", "/api/v1/warehouses/trial/events", "/api/v1/events/upcoming"} {
			var list []map[string]any
			e.do("GET", path, "", nil, 200, &list)
			if len(list) != n {
				t.Fatalf("%s: %d entries, want %d", path, len(list), n)
			}
		}
		e.do("GET", "/api/v1/items/"+item.ID, "", nil, status, nil)
		e.do("GET", "/api/v1/events/"+sale.ID, "", nil, status, nil)
		e.do("GET", "/api/v1/warehouses/trial", "", nil, 200, nil)
	}
	seen(true)

	set := "/api/v1/platform/warehouses/" + wh.ID + "/trial"
	e.do("PUT", set, owner, map[string]any{"ends": "2099-01-01"}, 403, nil)
	e.do("PUT", set, admin, map[string]any{"ends": "2020-01-01"}, 200, nil)
	seen(false)
	e.do("POST", "/api/v1/requests", visitor, map[string]any{"item_id": item.ID, "description": "Still there?"}, 404, nil)
	e.do("POST", base+"/items", owner, map[string]any{"name": "Chair", "category": "furniture"}, 403, nil)
	e.do("POST", base+"/plan-request", owner, map[string]any{"kind": "quota", "limit_key": "trial", "note": "more time"}, 201, nil)

	e.do("PUT", set, admin, map[string]any{"ends": "2020-01-01", "unblocked": true}, 200, nil)
	seen(true)
	e.do("PUT", set, admin, map[string]any{"ends": "2099-01-01"}, 200, nil)
	seen(true)

	// A paid plan has no trial; going back to Free starts a new one.
	e.do("PUT", set, admin, map[string]any{"ends": "2020-01-01"}, 200, nil)
	e.do("PATCH", "/api/v1/platform/warehouses/"+wh.ID+"/plan", admin, map[string]any{"plan": "basic"}, 200, nil)
	seen(true)
	e.do("PUT", set, admin, map[string]any{"ends": "2099-01-01"}, 404, nil)
	e.do("PATCH", "/api/v1/platform/warehouses/"+wh.ID+"/plan", admin, map[string]any{"plan": "free"}, 200, nil)
	seen(true)
}
