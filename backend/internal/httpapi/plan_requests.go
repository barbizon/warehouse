package httpapi

import (
	"context"
	"errors"
	"log"
	"strconv"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// PlanRequest is an owner's request for more quota, a plan or a custom plan.
type PlanRequest struct {
	ID            string  `json:"id"`
	WarehouseID   string  `json:"warehouse_id"`
	WarehouseName string  `json:"warehouse_name"`
	WarehouseSlug string  `json:"warehouse_slug"`
	Kind          string  `json:"kind"`
	Plan          *string `json:"plan"`
	Months        *int    `json:"months"`
	// Price: the total for the period, at the time of asking.
	Price     *int       `json:"price"`
	LimitKey  string     `json:"limit_key"`
	Note      string     `json:"note"`
	Status    string     `json:"status"`
	CreatedAt time.Time  `json:"created_at"`
	DecidedAt *time.Time `json:"decided_at"`
	// DeclineReason is shown to the owner only when ReasonSent.
	DeclineReason string `json:"decline_reason"`
	ReasonSent    bool   `json:"reason_sent"`
}

const planRequestSelect = `SELECT r.id::text, r.warehouse_id::text, w.name, w.slug, r.kind, r.plan_key, r.months, r.price, r.limit_key, r.note, r.status, r.created_at, r.decided_at, r.decline_reason, r.reason_sent
	FROM plan_requests r JOIN warehouses w ON w.id=r.warehouse_id `

// planRank orders the plans for upgrades; 'custom' and no plan rank with free.
var planRank = map[string]int{"free": 0, "basic": 1, "pro": 2}

func (s *Server) businessOn(ctx context.Context) (bool, error) {
	var v string
	err := s.db.QueryRow(ctx, `SELECT value FROM site_settings WHERE key='business'`).Scan(&v)
	return v == "on", err
}

// GET /platform/business
func (s *Server) getBusiness(c *fiber.Ctx) error {
	on, err := s.businessOn(c.UserContext())
	if err != nil {
		return err
	}
	return c.JSON(fiber.Map{"business": on})
}

// PUT /platform/business {"business": bool}
func (s *Server) setBusiness(c *fiber.Ctx) error {
	var in struct {
		Business bool `json:"business"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	v := "off"
	if in.Business {
		v = "on"
	}
	if _, err := s.db.Exec(c.UserContext(), `UPDATE site_settings SET value=$1 WHERE key='business'`, v); err != nil {
		return err
	}
	return c.JSON(fiber.Map{"business": in.Business})
}

func (s *Server) salesAllowed(ctx context.Context) (bool, error) {
	var v string
	err := s.db.QueryRow(ctx, `SELECT value FROM site_settings WHERE key='sales'`).Scan(&v)
	return v == "on", err
}

// GET /platform/sales
func (s *Server) getSales(c *fiber.Ctx) error {
	on, err := s.salesAllowed(c.UserContext())
	if err != nil {
		return err
	}
	return c.JSON(fiber.Map{"sales": on})
}

// PUT /platform/sales {"sales": bool}
func (s *Server) setSales(c *fiber.Ctx) error {
	var in struct {
		Sales bool `json:"sales"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	v := "off"
	if in.Sales {
		v = "on"
	}
	if _, err := s.db.Exec(c.UserContext(), `UPDATE site_settings SET value=$1 WHERE key='sales'`, v); err != nil {
		return err
	}
	return c.JSON(fiber.Map{"sales": in.Sales})
}

// requireSales stops an owner from posting a sale while the site or their warehouse does not allow sales.
func (s *Server) requireSales(c *fiber.Ctx) error {
	if currentStaff(c).Role != roleOwner {
		return nil
	}
	on, err := s.salesAllowed(c.UserContext())
	if err != nil {
		return err
	}
	if !on {
		return fiber.NewError(403, "only items can be posted at the moment")
	}
	l, err := s.loadLimits(c.UserContext(), scopedWarehouse(c))
	if err == nil && !l.AllowSales {
		return fiber.NewError(403, "sales are not included for your warehouse")
	}
	return err
}

// requireItems stops an owner whose warehouse does not allow items from posting a new one.
func (s *Server) requireItems(c *fiber.Ctx) error {
	if currentStaff(c).Role != roleOwner {
		return nil
	}
	l, err := s.loadLimits(c.UserContext(), scopedWarehouse(c))
	if err == nil && !l.AllowItems {
		return fiber.NewError(403, "items are not included for your warehouse")
	}
	return err
}

// usageView is loadLimits plus what the owner can ask for: the business switch, open request and plans on offer.
func (s *Server) usageView(ctx context.Context, wid string) (warehouseLimits, error) {
	l, err := s.loadLimits(ctx, wid)
	if err != nil {
		return l, err
	}
	if l.Business, err = s.businessOn(ctx); err != nil {
		return l, err
	}
	if l.SalesOpen, err = s.salesAllowed(ctx); err != nil {
		return l, err
	}
	r, err := one(ctx, s, "none", pgx.RowToStructByPos[PlanRequest], planRequestSelect+`WHERE r.warehouse_id=$1 ORDER BY r.created_at DESC LIMIT 1`, wid)
	var fe *fiber.Error
	if err != nil && !(errors.As(err, &fe) && fe.Code == 404) {
		return l, err
	}
	if err == nil && r.Status != "approved" {
		if !r.ReasonSent {
			r.DeclineReason = ""
		}
		l.Request = &r
	}
	l.Offers = []PlanDef{}
	if !l.Business {
		return l, nil
	}
	defs, err := s.loadPlanDefs(ctx)
	if err != nil {
		return l, err
	}
	current := 0
	if l.Plan != nil {
		current = planRank[*l.Plan]
	}
	for i := range defs {
		if planRank[defs[i].Key] > current {
			l.Offers = append(l.Offers, defs[i])
		}
	}
	return l, nil
}

// POST /admin/warehouses/:wid/plan-request
func (s *Server) createPlanRequest(c *fiber.Ctx) error {
	st := currentStaff(c)
	if st.Role != roleOwner {
		return fiber.NewError(403, "only the warehouse owner can send this request")
	}
	var in struct {
		Kind     string `json:"kind"`
		Plan     string `json:"plan"`
		Months   int    `json:"months"`
		LimitKey string `json:"limit_key"`
		Note     string `json:"note"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := oneOf("kind", in.Kind, "quota", "plan", "custom"); err != nil {
		return err
	}
	if err := oneOf("limit_key", in.LimitKey, "", "max_active_items", "max_active_sales", "items_per_month", "sales_per_month", "photos_per_post", "max_warehouses", "sales", "items"); err != nil {
		return err
	}
	note, err := optionalText("note", in.Note, 1000)
	if err != nil {
		return err
	}
	ctx := c.UserContext()
	l, err := s.usageView(ctx, scopedWarehouse(c))
	if err != nil {
		return err
	}
	if l.Trusted {
		return fiber.NewError(403, "a trusted warehouse has no limits")
	}
	if l.Business && in.Kind == "quota" {
		return badRequest("choose a plan or ask for a custom plan")
	}
	if !l.Business && in.Kind != "quota" {
		return badRequest("plans are not available")
	}
	var plan *string
	var months, price *int
	if in.Kind == "plan" {
		var offer *PlanDef
		for i := range l.Offers {
			if l.Offers[i].Key == in.Plan {
				offer = &l.Offers[i]
			}
		}
		if offer == nil {
			return badRequest("choose a plan")
		}
		for i := range offer.Periods {
			if offer.Periods[i].Months == in.Months {
				plan, months, price = &offer.Key, &offer.Periods[i].Months, &offer.Periods[i].Price
			}
		}
		if plan == nil {
			return badRequest("choose a period")
		}
	}
	var id string
	err = s.db.QueryRow(ctx, `INSERT INTO plan_requests(warehouse_id, staff_id, kind, plan_key, months, price, limit_key, note)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id::text`, scopedWarehouse(c), st.ID, in.Kind, plan, months, price, in.LimitKey, note).Scan(&id)
	if isUniqueViolation(err) {
		return fiber.NewError(409, "you already have a request waiting")
	}
	if err != nil {
		return err
	}
	r, err := one(ctx, s, "request not found", pgx.RowToStructByPos[PlanRequest], planRequestSelect+`WHERE r.id=$1`, id)
	if err != nil {
		return err
	}
	s.notifyPlanRequest(ctx, r)
	return c.Status(201).JSON(r)
}

func (s *Server) notifyPlanRequest(ctx context.Context, r PlanRequest) {
	if !s.notifyOn(ctx, "plan_request") {
		return
	}
	body := r.WarehouseName
	if r.Plan != nil {
		body += " — " + *r.Plan + " × " + strconv.Itoa(*r.Months)
	}
	admins, err := many(ctx, s, pgx.RowTo[string], `SELECT id::text FROM staff_accounts WHERE role='superadmin'`)
	if err == nil {
		err = s.enqueueStaff(ctx, "plan_request", admins, pushPayload{URL: "/#/admin?tab=warehouses", Text: map[string]pushText{
			"en": {Title: "New quota or plan request", Body: body},
			"he": {Title: "בקשה חדשה למכסה או לתוכנית", Body: body},
		}})
	}
	if err != nil {
		log.Printf("plan request %s: notify admins: %v", r.ID, err)
	}
}

func (s *Server) notifyPlanDecision(ctx context.Context, staffID, warehouseName string, approved bool) {
	if !s.notifyOn(ctx, "plan_request_decided") {
		return
	}
	en, he := "Your request was declined", "הבקשה שלך נדחתה"
	if approved {
		en, he = "Your request was approved", "הבקשה שלך אושרה"
	}
	if err := s.enqueueStaff(ctx, "plan_request_decided", []string{staffID}, pushPayload{URL: "/#/admin", Text: map[string]pushText{
		"en": {Title: en, Body: warehouseName},
		"he": {Title: he, Body: warehouseName},
	}}); err != nil {
		log.Printf("plan request: notify owner %s: %v", staffID, err)
	}
}

// GET /platform/plan-requests: waiting ones, or with ?decided=1 the answered ones.
func (s *Server) planRequests(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[PlanRequest], planRequestSelect+decidedFilter(c, "r"))
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// approvePlanRequest moves the warehouse to the requested plan for the requested period.
func (s *Server) approvePlanRequest(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "request not found")
	}
	ctx := c.UserContext()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var kind, wid, staffID, name string
	var plan *string
	var months, price *int
	err = tx.QueryRow(ctx, `SELECT r.kind, r.warehouse_id::text, r.staff_id::text, w.name, r.plan_key, r.months, r.price
		FROM plan_requests r JOIN warehouses w ON w.id=r.warehouse_id WHERE r.id=$1 AND r.status='pending' FOR UPDATE OF r`, id).
		Scan(&kind, &wid, &staffID, &name, &plan, &months, &price)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(404, "this request was already handled")
	}
	if err != nil {
		return err
	}
	if kind != "plan" {
		return badRequest("only a plan request can be approved; set the warehouse's limits instead")
	}
	if _, err = tx.Exec(ctx, movePlanSQL, wid, plan); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE warehouses SET price=round($2::int::numeric / $3::int)::int, plan_months=$3::int, plan_until=now() + make_interval(months => $3::int) WHERE id=$1`, wid, price, months); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE plan_requests SET status='approved', decided_at=now() WHERE id=$1`, id); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	s.notifyPlanDecision(ctx, staffID, name, true)
	return c.SendStatus(204)
}

func (s *Server) declinePlanRequest(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "request not found")
	}
	reason, send, err := readDecline(c)
	if err != nil {
		return err
	}
	ctx := c.UserContext()
	var staffID, name string
	err = s.db.QueryRow(ctx, `UPDATE plan_requests r SET status='declined', decided_at=now(), decline_reason=$2, reason_sent=$3 FROM warehouses w
		WHERE r.id=$1 AND r.status='pending' AND w.id=r.warehouse_id RETURNING r.staff_id::text, w.name`, id, reason, send).Scan(&staffID, &name)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(404, "this request was already handled")
	}
	if err != nil {
		return err
	}
	s.notifyPlanDecision(ctx, staffID, declineBody(name, reason, send), false)
	return c.SendStatus(204)
}

// closeQuotaRequest: saving a warehouse's limits answers its waiting quota or custom request.
func (s *Server) closeQuotaRequest(ctx context.Context, wid string) error {
	var staffID, name string
	err := s.db.QueryRow(ctx, `UPDATE plan_requests r SET status='approved', decided_at=now() FROM warehouses w
		WHERE r.warehouse_id=$1 AND r.status='pending' AND r.kind IN ('quota','custom') AND w.id=r.warehouse_id
		RETURNING r.staff_id::text, w.name`, wid).Scan(&staffID, &name)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	s.notifyPlanDecision(ctx, staffID, name, true)
	return nil
}
