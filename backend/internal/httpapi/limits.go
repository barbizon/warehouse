package httpapi

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// Limits are the four posting limits of a warehouse.
type Limits struct {
	MaxActiveItems int `json:"max_active_items"`
	MaxActiveSales int `json:"max_active_sales"`
	ItemsPerMonth  int `json:"items_per_month"`
	SalesPerMonth  int `json:"sales_per_month"`
	PhotosPerPost  int `json:"photos_per_post"`
	// MaxWarehouses: how many warehouses the owner may run in all.
	MaxWarehouses int `json:"max_warehouses"`
}

// LimitOverrides are a warehouse's own limits; nil means the platform default.
type LimitOverrides struct {
	MaxActiveItems *int `json:"max_active_items"`
	MaxActiveSales *int `json:"max_active_sales"`
	ItemsPerMonth  *int `json:"items_per_month"`
	SalesPerMonth  *int `json:"sales_per_month"`
	PhotosPerPost  *int `json:"photos_per_post"`
	MaxWarehouses  *int `json:"max_warehouses"`
}

// Usage is what a warehouse has posted, against its limits.
type Usage struct {
	ActiveItems int `json:"active_items"`
	ActiveSales int `json:"active_sales"`
	ItemsMonth  int `json:"items_month"`
	SalesMonth  int `json:"sales_month"`
	// Warehouses: the most warehouses any owner of this warehouse runs.
	Warehouses int `json:"warehouses"`
}

type warehouseLimits struct {
	Trusted       bool           `json:"trusted"`
	Plan          *string        `json:"plan"`
	Price         *int           `json:"price"`
	AllowHours    bool           `json:"allow_hours"`
	AllowNotify   bool           `json:"allow_notify"`
	AllowStanding bool           `json:"allow_standing"`
	Defaults      Limits         `json:"defaults"`
	Overrides     LimitOverrides `json:"overrides"`
	Limits        Limits         `json:"limits"`
	Used          Usage          `json:"used"`
	PlanMonths    *int           `json:"plan_months"`
	PlanUntil     *time.Time     `json:"plan_until"`
	// The trial of a free-plan warehouse: its last day, and whether its content is hidden now.
	TrialEnds *string `json:"trial_ends"`
	Blocked   bool    `json:"blocked"`
	// Filled by usageView only.
	Business bool `json:"business"`
	// AllowSales and AllowItems are this warehouse's own (from its plan).
	AllowSales bool         `json:"allow_sales"`
	AllowItems bool         `json:"allow_items"`
	Request    *PlanRequest `json:"request"`
	Offers     []PlanDef    `json:"offers"`
}

// A sale counts as active while it is published and not over; months follow Israel time.
const (
	activeSaleCond = `status='published' AND COALESCE(ends_at, starts_at, 'infinity') > now()`
	thisMonthCond  = `created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Jerusalem') AT TIME ZONE 'Asia/Jerusalem'`
)

func (s *Server) loadLimits(ctx context.Context, wid string) (warehouseLimits, error) {
	var l warehouseLimits
	err := s.db.QueryRow(ctx, `SELECT w.trusted, w.plan, w.price, w.allow_hours OR w.trusted, w.allow_notify OR w.trusted, w.allow_standing OR w.trusted, w.allow_sales OR w.trusted, w.allow_items OR w.trusted,
		p.max_active_items, p.max_active_sales, p.items_per_month, p.sales_per_month, p.photos_per_post, p.max_warehouses,
		w.max_active_items, w.max_active_sales, w.items_per_month, w.sales_per_month, w.photos_per_post, w.max_warehouses,
		(SELECT count(*) FROM inventory_items WHERE warehouse_id=w.id AND status='available'),
		(SELECT count(*) FROM opening_events WHERE warehouse_id=w.id AND `+activeSaleCond+`),
		(SELECT count(*) FROM inventory_items WHERE warehouse_id=w.id AND `+thisMonthCond+`),
		(SELECT count(*) FROM opening_events WHERE warehouse_id=w.id AND `+thisMonthCond+`),
		(SELECT COALESCE(max(n), 0) FROM (SELECT count(*) n FROM staff_warehouses x
			WHERE x.staff_id IN (SELECT staff_id FROM staff_warehouses WHERE warehouse_id=w.id) GROUP BY x.staff_id) t),
		w.plan_months, w.plan_until, to_char(w.trial_ends, 'YYYY-MM-DD'), warehouse_blocked(w)
		FROM warehouses w, platform_limits p WHERE w.id=$1`, wid).Scan(&l.Trusted, &l.Plan, &l.Price, &l.AllowHours, &l.AllowNotify, &l.AllowStanding, &l.AllowSales, &l.AllowItems,
		&l.Defaults.MaxActiveItems, &l.Defaults.MaxActiveSales, &l.Defaults.ItemsPerMonth, &l.Defaults.SalesPerMonth, &l.Defaults.PhotosPerPost, &l.Defaults.MaxWarehouses,
		&l.Overrides.MaxActiveItems, &l.Overrides.MaxActiveSales, &l.Overrides.ItemsPerMonth, &l.Overrides.SalesPerMonth, &l.Overrides.PhotosPerPost, &l.Overrides.MaxWarehouses,
		&l.Used.ActiveItems, &l.Used.ActiveSales, &l.Used.ItemsMonth, &l.Used.SalesMonth, &l.Used.Warehouses,
		&l.PlanMonths, &l.PlanUntil, &l.TrialEnds, &l.Blocked)
	if errors.Is(err, pgx.ErrNoRows) {
		return l, fiber.NewError(404, "warehouse not found")
	}
	pick := func(o *int, d int) int {
		if o != nil {
			return *o
		}
		return d
	}
	l.Limits = Limits{
		MaxActiveItems: pick(l.Overrides.MaxActiveItems, l.Defaults.MaxActiveItems),
		MaxActiveSales: pick(l.Overrides.MaxActiveSales, l.Defaults.MaxActiveSales),
		ItemsPerMonth:  pick(l.Overrides.ItemsPerMonth, l.Defaults.ItemsPerMonth),
		SalesPerMonth:  pick(l.Overrides.SalesPerMonth, l.Defaults.SalesPerMonth),
		PhotosPerPost:  pick(l.Overrides.PhotosPerPost, l.Defaults.PhotosPerPost),
		MaxWarehouses:  pick(l.Overrides.MaxWarehouses, l.Defaults.MaxWarehouses),
	}
	if l.Trusted {
		l.Limits.PhotosPerPost = maxPhotos
	}
	return l, err
}

// checkLimits stops an owner who is over a limit. newPost: a new item or sale is being created;
// becomesActive: the item or sale turns active now. The main admin and trusted sellers have no limits.
func (s *Server) checkLimits(c *fiber.Ctx, sale, newPost, becomesActive bool) error {
	if currentStaff(c).Role != roleOwner || (!newPost && !becomesActive) {
		return nil
	}
	l, err := s.loadLimits(c.UserContext(), scopedWarehouse(c))
	if err != nil || l.Trusted {
		return err
	}
	if l.Blocked {
		return fiber.NewError(403, "your trial period has ended")
	}
	if sale {
		if newPost && l.Used.SalesMonth >= l.Limits.SalesPerMonth {
			return fiber.NewError(403, "you reached this month's limit of new sales")
		}
		if becomesActive && l.Used.ActiveSales >= l.Limits.MaxActiveSales {
			return fiber.NewError(403, "you reached the limit of active sales")
		}
		return nil
	}
	if newPost && l.Used.ItemsMonth >= l.Limits.ItemsPerMonth {
		return fiber.NewError(403, "you reached this month's limit of new items")
	}
	if becomesActive && l.Used.ActiveItems >= l.Limits.MaxActiveItems {
		return fiber.NewError(403, "you reached the limit of items for sale")
	}
	return nil
}

// warehouseUsage: limits and usage for the warehouse's own admin pages.
func (s *Server) warehouseUsage(c *fiber.Ctx) error {
	l, err := s.usageView(c.UserContext(), scopedWarehouse(c))
	if err != nil {
		return err
	}
	return c.JSON(l)
}

func validLimits(l Limits) error {
	for _, v := range []int{l.MaxActiveItems, l.MaxActiveSales, l.ItemsPerMonth, l.SalesPerMonth} {
		if v < 0 || v > 100000 {
			return badRequest("limits must be numbers from 0 to 100000")
		}
	}
	if l.PhotosPerPost < 1 || l.PhotosPerPost > maxPhotos {
		return badRequest("photos per item or sale must be from 1 to 12")
	}
	if l.MaxWarehouses < 1 || l.MaxWarehouses > maxWarehouses {
		return badRequest("warehouses per owner must be from 1 to 50")
	}
	return nil
}

// maxWarehouses is the most warehouses a limit can allow one owner.
const maxWarehouses = 50

// platformWarehouseLimits / setWarehouseLimits: the main admin's per-warehouse view and overrides.
func (s *Server) platformWarehouseLimits(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "warehouse not found")
	}
	l, err := s.usageView(c.UserContext(), id)
	if err != nil {
		return err
	}
	return c.JSON(l)
}

func (s *Server) setWarehouseLimits(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "warehouse not found")
	}
	var in struct {
		LimitOverrides
		AllowHours    *bool `json:"allow_hours"`
		AllowNotify   *bool `json:"allow_notify"`
		AllowStanding *bool `json:"allow_standing"`
		AllowSales    *bool `json:"allow_sales"`
		AllowItems    *bool `json:"allow_items"`
		Price         *int  `json:"price"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	for _, v := range []*int{in.MaxActiveItems, in.MaxActiveSales, in.ItemsPerMonth, in.SalesPerMonth} {
		if v != nil && (*v < 0 || *v > 100000) {
			return badRequest("limits must be numbers from 0 to 100000")
		}
	}
	if v := in.PhotosPerPost; v != nil && (*v < 1 || *v > maxPhotos) {
		return badRequest("photos per item or sale must be from 1 to 12")
	}
	if v := in.MaxWarehouses; v != nil && (*v < 1 || *v > maxWarehouses) {
		return badRequest("warehouses per owner must be from 1 to 50")
	}
	if in.Price != nil && (*in.Price < 0 || *in.Price > 100000) {
		return badRequest("the price must be from 0 to 100000")
	}
	// A warehouse on a plan whose values are changed by hand moves to 'custom'.
	tag, err := s.db.Exec(c.UserContext(), `UPDATE warehouses SET max_active_items=$2, max_active_sales=$3, items_per_month=$4, sales_per_month=$5, photos_per_post=$6,
		allow_hours=COALESCE($7, allow_hours), allow_notify=COALESCE($8, allow_notify), price=$9, max_warehouses=$10, allow_standing=COALESCE($11, allow_standing), allow_sales=COALESCE($12, allow_sales), allow_items=COALESCE($13, allow_items),
		plan=CASE WHEN plan IS NOT NULL AND (max_active_items, max_active_sales, items_per_month, sales_per_month, photos_per_post, allow_hours, allow_notify, price, max_warehouses, allow_standing, allow_sales, allow_items)
			IS DISTINCT FROM ($2, $3, $4, $5, $6, COALESCE($7, allow_hours), COALESCE($8, allow_notify), $9, $10, COALESCE($11, allow_standing), COALESCE($12, allow_sales), COALESCE($13, allow_items)) THEN 'custom' ELSE plan END
		WHERE id=$1`,
		id, in.MaxActiveItems, in.MaxActiveSales, in.ItemsPerMonth, in.SalesPerMonth, in.PhotosPerPost, in.AllowHours, in.AllowNotify, in.Price, in.MaxWarehouses, in.AllowStanding, in.AllowSales, in.AllowItems)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(404, "warehouse not found")
	}
	if err := s.closeQuotaRequest(c.UserContext(), id); err != nil {
		return err
	}
	return s.platformWarehouseLimits(c)
}

func (s *Server) setWarehouseTrusted(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "warehouse not found")
	}
	var in struct {
		Trusted bool `json:"trusted"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	w, err := one(c.UserContext(), s, "warehouse not found", pgx.RowToStructByPos[Warehouse],
		`UPDATE warehouses SET trusted=$2 WHERE id=$1 RETURNING `+warehouseCols, id, in.Trusted)
	if err != nil {
		return err
	}
	return c.JSON(w)
}

// Ratings: anyone signed in rates a warehouse 1-5 stars, except its own staff.
type ratingView struct {
	Avg   float64 `json:"rating_avg"`
	Count int     `json:"rating_count"`
	Mine  *int    `json:"mine"`
}

func (s *Server) ratingOf(ctx context.Context, wid string, visitor *string) (ratingView, error) {
	var r ratingView
	err := s.db.QueryRow(ctx, `SELECT COALESCE(avg(stars), 0)::float8, count(*)::int,
		(SELECT stars FROM warehouse_ratings WHERE warehouse_id=$1 AND visitor_id=$2::uuid)
		FROM warehouse_ratings WHERE warehouse_id=$1`, wid, visitor).Scan(&r.Avg, &r.Count, &r.Mine)
	return r, err
}

func (s *Server) getRating(c *fiber.Ctx) error {
	w, err := s.activeWarehouse(c)
	if err != nil {
		return err
	}
	r, err := s.ratingOf(c.UserContext(), w.ID, visitorID(c))
	if err != nil {
		return err
	}
	return c.JSON(r)
}

func (s *Server) rateWarehouse(c *fiber.Ctx) error {
	w, err := s.activeWarehouse(c)
	if err != nil {
		return err
	}
	if st := currentClaims(c); st.Role == roleOwner {
		var own bool
		if err := s.db.QueryRow(c.UserContext(), `SELECT EXISTS(SELECT 1 FROM staff_warehouses WHERE staff_id=$1 AND warehouse_id=$2)`, st.Subject, w.ID).Scan(&own); err != nil {
			return err
		}
		if own {
			return fiber.NewError(403, "you cannot rate your own warehouse")
		}
	}
	var in struct {
		Stars int `json:"stars"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if in.Stars < 1 || in.Stars > 5 {
		return badRequest("choose 1 to 5 stars")
	}
	vid := visitorID(c)
	if _, err := s.db.Exec(c.UserContext(), `INSERT INTO warehouse_ratings(warehouse_id, visitor_id, stars) VALUES($1,$2,$3)
		ON CONFLICT (warehouse_id, visitor_id) DO UPDATE SET stars=EXCLUDED.stars, updated_at=now()`, w.ID, *vid, in.Stars); err != nil {
		return err
	}
	r, err := s.ratingOf(c.UserContext(), w.ID, vid)
	if err != nil {
		return err
	}
	return c.JSON(r)
}

// saleNotOver: a sale with these times still counts as active once published.
func saleNotOver(starts, ends *time.Time) bool {
	if ends != nil {
		return ends.After(time.Now())
	}
	// No time at all is a standing sale: never over.
	return starts == nil || starts.After(time.Now())
}

// itemBecomesActive checks the active-items limit when a sold item is put back up for sale.
func (s *Server) itemBecomesActive(c *fiber.Ctx, wid, id, status string) error {
	if status != "available" {
		return nil
	}
	var old string
	err := s.db.QueryRow(c.UserContext(), `SELECT status FROM inventory_items WHERE id=$1 AND warehouse_id=$2`, id, wid).Scan(&old)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(404, "item not found")
	}
	if err != nil {
		return err
	}
	return s.checkLimits(c, false, false, old != "available")
}

// maxPhotos is the most photos any item or sale can have, also for the main admin and trusted sellers.
const maxPhotos = 12

// checkPhotos stops an owner from saving more photos than their warehouse allows.
func (s *Server) checkPhotos(c *fiber.Ctx, n int) error {
	if currentStaff(c).Role != roleOwner || n <= 1 {
		return nil
	}
	l, err := s.loadLimits(c.UserContext(), scopedWarehouse(c))
	if err != nil {
		return err
	}
	if n > l.Limits.PhotosPerPost {
		return fiber.NewError(403, "too many photos for one item or sale")
	}
	return nil
}

// A new warehouse starts on the Free plan, with the plan's values copied onto it.
const (
	freePlanCols = `plan, price, max_active_items, max_active_sales, items_per_month, sales_per_month, photos_per_post, allow_hours, allow_notify, max_warehouses, allow_standing, allow_sales, allow_items`
	freePlanVals = `'free', p.price, p.max_active_items, p.max_active_sales, p.items_per_month, p.sales_per_month, p.photos_per_post, p.hours, p.notify, p.max_warehouses, p.standing, p.sales, p.items
		FROM plans p WHERE p.key='free'`
)

// Plans (draft for future billing): the main admin moves any warehouse to a plan. Not enforced yet.
var planNames = map[string]bool{"free": true, "basic": true, "pro": true, "custom": true}

type warehousePlan struct {
	WarehouseID string  `json:"warehouse_id"`
	Plan        *string `json:"plan"`
}

// GET /platform/plans
func (s *Server) warehousePlans(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[warehousePlan], `SELECT id::text, plan FROM warehouses`)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// movePlanSQL moves warehouse $1 to plan $2. Moving to a plan copies its current values onto the warehouse;
// "custom" and "no plan" keep what it has. Any earlier period ends.
const movePlanSQL = `UPDATE warehouses w SET plan=$2, plan_months=NULL, plan_until=NULL,
	max_active_items=COALESCE(p.max_active_items, w.max_active_items), max_active_sales=COALESCE(p.max_active_sales, w.max_active_sales),
	items_per_month=COALESCE(p.items_per_month, w.items_per_month), sales_per_month=COALESCE(p.sales_per_month, w.sales_per_month),
	photos_per_post=COALESCE(p.photos_per_post, w.photos_per_post), price=COALESCE(p.price, w.price), allow_hours=COALESCE(p.hours, w.allow_hours), allow_notify=COALESCE(p.notify, w.allow_notify), allow_standing=COALESCE(p.standing, w.allow_standing), allow_sales=COALESCE(p.sales, w.allow_sales), allow_items=COALESCE(p.items, w.allow_items),
	max_warehouses=COALESCE(p.max_warehouses, w.max_warehouses)
	FROM (SELECT 1) one LEFT JOIN plans p ON p.key=$2
	WHERE w.id=$1 RETURNING w.id::text, w.plan`

// PATCH /platform/warehouses/:id/plan  {"plan": "basic"} or {"plan": null}
func (s *Server) setWarehousePlan(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "warehouse not found")
	}
	var in struct {
		Plan *string `json:"plan"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if in.Plan != nil && !planNames[*in.Plan] {
		return badRequest("choose a plan")
	}
	var out warehousePlan
	err := s.db.QueryRow(c.UserContext(), movePlanSQL, id, in.Plan).Scan(&out.WarehouseID, &out.Plan)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(404, "warehouse not found")
	}
	if err != nil {
		return err
	}
	return c.JSON(out)
}

// PlanDef is one plan as the main admin configures it.
type PlanDef struct {
	Key   string `json:"key"`
	Price int    `json:"price"`
	Limits
	Hours    bool `json:"hours"`
	Notify   bool `json:"notify"`
	Standing bool `json:"standing"`
	Sales    bool `json:"sales"`
	Items    bool `json:"items"`
	// Periods the plan is offered for, shortest first.
	Periods []PlanPeriod `json:"periods"`
}

// PlanPeriod is one period a plan is offered for; Price is the total for the whole period.
type PlanPeriod struct {
	Months int `json:"months"`
	Price  int `json:"price"`
}

func (s *Server) loadPlanDefs(ctx context.Context) ([]PlanDef, error) {
	rows, err := s.db.Query(ctx, `SELECT key, price, max_active_items, max_active_sales, items_per_month, sales_per_month, photos_per_post, max_warehouses, hours, notify, standing, sales, items,
		(SELECT COALESCE(json_agg(json_build_object('months', months, 'price', price) ORDER BY months), '[]'::json) FROM plan_periods WHERE plan_key=plans.key)
		FROM plans ORDER BY sort`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PlanDef{}
	for rows.Next() {
		var p PlanDef
		if err := rows.Scan(&p.Key, &p.Price, &p.MaxActiveItems, &p.MaxActiveSales, &p.ItemsPerMonth, &p.SalesPerMonth, &p.PhotosPerPost, &p.MaxWarehouses, &p.Hours, &p.Notify, &p.Standing, &p.Sales, &p.Items, &p.Periods); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// GET /platform/plan-defs
func (s *Server) planDefs(c *fiber.Ctx) error {
	out, err := s.loadPlanDefs(c.UserContext())
	if err != nil {
		return err
	}
	return c.JSON(out)
}

// PUT /platform/plan-defs/:key. Warehouses already on the plan gain what was raised and keep the rest.
func (s *Server) setPlanDef(c *fiber.Ctx) error {
	var in PlanDef
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := validLimits(in.Limits); err != nil {
		return err
	}
	if len(in.Periods) == 0 {
		return badRequest("choose at least one period")
	}
	for _, p := range in.Periods {
		if p.Months != 1 && p.Months != 3 && p.Months != 6 && p.Months != 12 {
			return badRequest("choose a period")
		}
		if p.Price < 0 || p.Price > 100000 {
			return badRequest("the price must be from 0 to 100000")
		}
	}
	// The plan's own price is a month: that of the 1-month period, or of the shortest period on offer.
	slices.SortFunc(in.Periods, func(a, b PlanPeriod) int { return a.Months - b.Months })
	in.Price = (in.Periods[0].Price + in.Periods[0].Months/2) / in.Periods[0].Months
	in.Key = c.Params("key")
	ctx := c.UserContext()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `UPDATE plans SET price=$2, max_active_items=$3, max_active_sales=$4, items_per_month=$5, sales_per_month=$6, photos_per_post=$7, hours=$8, notify=$9, max_warehouses=$10, standing=$11, sales=$12, items=$13 WHERE key=$1`,
		in.Key, in.Price, in.MaxActiveItems, in.MaxActiveSales, in.ItemsPerMonth, in.SalesPerMonth, in.PhotosPerPost, in.Hours, in.Notify, in.MaxWarehouses, in.Standing, in.Sales, in.Items)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(404, "plan not found")
	}
	if _, err := tx.Exec(ctx, `DELETE FROM plan_periods WHERE plan_key=$1`, in.Key); err != nil {
		return err
	}
	for _, p := range in.Periods {
		if _, err := tx.Exec(ctx, `INSERT INTO plan_periods(plan_key, months, price) VALUES($1,$2,$3)`, in.Key, p.Months, p.Price); err != nil {
			return err
		}
	}
	// Warehouses on the plan get any limit raised or feature added; nothing is taken away and their price stays.
	if _, err := tx.Exec(ctx, `UPDATE warehouses SET
		max_active_items=GREATEST(max_active_items, $2), max_active_sales=GREATEST(max_active_sales, $3),
		items_per_month=GREATEST(items_per_month, $4), sales_per_month=GREATEST(sales_per_month, $5),
		photos_per_post=GREATEST(photos_per_post, $6), allow_hours=allow_hours OR $7, allow_notify=allow_notify OR $8,
		max_warehouses=GREATEST(max_warehouses, $9), allow_standing=allow_standing OR $10, allow_sales=allow_sales OR $11, allow_items=allow_items OR $12
		WHERE plan=$1`, in.Key, in.MaxActiveItems, in.MaxActiveSales, in.ItemsPerMonth, in.SalesPerMonth, in.PhotosPerPost, in.Hours, in.Notify, in.MaxWarehouses, in.Standing, in.Sales, in.Items); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	return c.JSON(in)
}

// requireHours stops an owner whose warehouse may not use opening hours.
func (s *Server) requireHours(c *fiber.Ctx) error {
	if currentStaff(c).Role != roleOwner {
		return nil
	}
	l, err := s.loadLimits(c.UserContext(), scopedWarehouse(c))
	if err != nil {
		return err
	}
	if !l.AllowHours {
		return fiber.NewError(403, "your plan does not include opening hours")
	}
	return nil
}

// requireDates stops an owner whose plan does not include sales without dates from saving one.
func (s *Server) requireDates(c *fiber.Ctx, starts *time.Time) error {
	if starts != nil || currentStaff(c).Role != roleOwner {
		return nil
	}
	l, err := s.loadLimits(c.UserContext(), scopedWarehouse(c))
	if err != nil {
		return err
	}
	if !l.AllowStanding {
		return badRequest("set the sale date and time")
	}
	return nil
}
