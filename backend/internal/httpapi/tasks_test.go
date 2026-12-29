package httpapi

import (
	"testing"
	"time"
)

func TestTasksOpenPerWarehouse(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	wh, owner := e.warehouse(admin, "tasks")
	other, otherOwner := e.warehouse(admin, "tasks-other")
	base := "/api/v1/admin/warehouses/" + wh.ID + "/tasks"

	var made struct{ ID string }
	e.do("POST", base, admin, map[string]any{"name": "Garage sale", "target_date": "2027-02-01", "steps": []string{"Flyer", "Post to groups"}}, 201, &made)
	e.do("GET", base, owner, nil, 403, nil)
	e.do("PATCH", "/api/v1/platform/warehouses/"+wh.ID+"/tasks", owner, map[string]any{"allow_tasks": true}, 403, nil)
	e.do("PATCH", "/api/v1/platform/warehouses/"+wh.ID+"/tasks", admin, map[string]any{"allow_tasks": true}, 200, nil)
	e.do("GET", base, owner, nil, 200, nil)
	e.do("GET", base, otherOwner, nil, 403, nil)
	// The owner's screen reads this to show the tab.
	var seen Warehouse
	e.do("GET", "/api/v1/admin/warehouses/"+wh.ID, owner, nil, 200, &seen)
	if !seen.AllowTasks {
		t.Fatal("the owner is not told tasks are open")
	}

	var got struct {
		Plan  taskPlan
		Steps []taskStep
	}
	e.do("GET", base+"/"+made.ID, owner, nil, 200, &got)
	if len(got.Steps) != 2 || got.Plan.NextStep != "Flyer" {
		t.Fatalf("new plan: %+v", got)
	}
	step := base + "/" + made.ID + "/steps/" + got.Steps[0].ID
	e.do("PUT", step, owner, map[string]any{"title": "Flyer", "status": "done"}, 204, nil)
	e.do("PUT", step, owner, map[string]any{"title": "Flyer, printed", "status": "done"}, 204, nil)
	e.do("POST", step+"/notes", owner, map[string]any{"note": "40 copies"}, 201, nil)
	e.do("GET", base+"/"+made.ID, owner, nil, 200, &got)
	history := got.Steps[0].Updates
	// One status change and one note: saving without changing the status adds nothing.
	if got.Plan.Done != 1 || got.Plan.Total != 2 || len(history) != 2 || history[0].Note != "40 copies" || history[1].Status != "done" {
		t.Fatalf("after work: %+v %+v", got.Plan, history)
	}
	e.do("PUT", step+"/notes/"+history[0].ID, owner, map[string]any{"note": "50 copies"}, 204, nil)
	e.do("PUT", step+"/notes/"+history[1].ID, owner, map[string]any{"note": "x"}, 404, nil)

	timed := map[string]any{"title": "Flyer", "status": "done", "starts_at": "2027-01-03T09:00:00+02:00", "ends_at": "2027-01-04T12:30:00+02:00"}
	e.do("PUT", step, owner, timed, 204, nil)
	e.do("GET", base+"/"+made.ID, owner, nil, 200, &got)
	if s := got.Steps[0]; s.StartsAt == nil || s.EndsAt == nil || s.EndsAt.Sub(*s.StartsAt) != 27*time.Hour+30*time.Minute {
		t.Fatalf("times not kept: %+v", s)
	}
	timed["ends_at"] = "2027-01-02T09:00:00+02:00"
	e.do("PUT", step, owner, timed, 400, nil)

	// The second step is due a day after the first.
	e.do("PUT", base+"/"+made.ID+"/steps/"+got.Steps[1].ID, owner, map[string]any{"title": "Post", "starts_at": "2027-01-10T09:00:00+02:00", "ends_at": "2027-01-10T18:00:00+02:00"}, 204, nil)
	e.do("GET", base+"/"+made.ID, owner, nil, 200, &got)
	early, late := *got.Steps[0].StartsAt, *got.Steps[1].StartsAt
	ids := []string{got.Steps[1].ID, got.Steps[0].ID}
	e.do("PUT", base+"/"+made.ID+"/order", owner, map[string]any{"ids": ids}, 204, nil)
	e.do("GET", base+"/"+made.ID, owner, nil, 200, &got)
	if got.Steps[0].ID != ids[0] || got.Steps[1].ID != ids[1] {
		t.Fatalf("order not saved: %+v", got.Steps)
	}
	if !got.Steps[0].StartsAt.Equal(early) || !got.Steps[1].StartsAt.Equal(late) {
		t.Fatalf("times did not follow the places: %v %v", got.Steps[0].StartsAt, got.Steps[1].StartsAt)
	}

	// A date that is earlier than the step above moves the step up.
	moved := got.Steps[1].ID
	e.do("PUT", base+"/"+made.ID+"/steps/"+moved, owner, map[string]any{"title": "Flyer", "starts_at": "2027-01-01T09:00:00+02:00"}, 204, nil)
	e.do("GET", base+"/"+made.ID, owner, nil, 200, &got)
	if got.Steps[0].ID != moved {
		t.Fatalf("not in date order: %+v", got.Steps)
	}

	last := base + "/" + made.ID + "/steps/" + got.Steps[1].ID
	e.do("PUT", last, owner, map[string]any{"title": "Post", "status": "paused"}, 204, nil)
	e.do("PUT", last, owner, map[string]any{"title": "Post", "status": "cancelled"}, 400, nil)

	dated := base + "/" + made.ID + "/steps/" + got.Steps[0].ID
	e.do("POST", dated+"/notes", owner, map[string]any{"note": "printed last week", "at": "2026-05-04T10:00:00Z"}, 201, nil)
	e.do("GET", base+"/"+made.ID, owner, nil, 200, &got)
	found := false
	for _, step := range got.Steps {
		for _, u := range step.Updates {
			found = found || (u.Note == "printed last week" && u.CreatedAt.Equal(time.Date(2026, 5, 4, 10, 0, 0, 0, time.UTC)))
		}
	}
	if !found {
		t.Fatalf("the update's date was not kept: %+v", got.Steps)
	}

	// Another warehouse's plan is not reachable, even once that warehouse has Tasks.
	e.do("PATCH", "/api/v1/platform/warehouses/"+other.ID+"/tasks", admin, map[string]any{"allow_tasks": true}, 200, nil)
	e.do("GET", "/api/v1/admin/warehouses/"+other.ID+"/tasks/"+made.ID, otherOwner, nil, 404, nil)
	e.do("DELETE", base+"/"+made.ID, owner, nil, 204, nil)
}
