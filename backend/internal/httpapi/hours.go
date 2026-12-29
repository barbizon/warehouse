package httpapi

import (
	"sort"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// OpenRange is one opening window on one weekday (0 = Sunday), times as "HH:MM".
type OpenRange struct {
	Weekday int    `json:"weekday"`
	Opens   string `json:"opens"`
	Closes  string `json:"closes"`
}

// WarehouseHours is one warehouse with its weekly hours, for the home page "open now" row.
type WarehouseHours struct {
	ID          string      `json:"id"`
	Slug        string      `json:"slug"`
	Name        string      `json:"name"`
	Address     string      `json:"address"`
	Trusted     bool        `json:"trusted"`
	LogoURL     string      `json:"logo_url"`
	RatingAvg   float64     `json:"rating_avg"`
	RatingCount int         `json:"rating_count"`
	Hours       []OpenRange `json:"hours"`
	// Photos: covers of its four newest items for sale, shown on the "open now" card.
	Photos []string `json:"photos"`
}

const maxRangesPerDay = 3

func (s *Server) hoursOf(c *fiber.Ctx, wid string) ([]OpenRange, error) {
	return many(c.UserContext(), s, pgx.RowToStructByPos[OpenRange],
		`SELECT h.weekday, to_char(h.opens, 'HH24:MI'), to_char(h.closes, 'HH24:MI') FROM warehouse_hours h JOIN warehouses w ON w.id=h.warehouse_id
		WHERE h.warehouse_id=$1 AND (w.allow_hours OR w.trusted) ORDER BY h.weekday, h.opens`, wid)
}

// GET /warehouses/:slug/hours
func (s *Server) warehouseHours(c *fiber.Ctx) error {
	w, err := s.activeWarehouse(c)
	if err != nil {
		return err
	}
	list, err := s.hoursOf(c, w.ID)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// GET /hours: every active warehouse that has opening hours.
func (s *Server) allHours(c *fiber.Ctx) error {
	type row struct {
		WarehouseHours
		Weekday int
		Opens   string
		Closes  string
	}
	cats, err := catsParam(c)
	if err != nil {
		return err
	}
	rows, err := s.db.Query(c.UserContext(), `SELECT w.id::text, w.slug, w.name, w.address, w.trusted, w.logo_url,
		(SELECT COALESCE(avg(r.stars), 0)::float8 FROM warehouse_ratings r WHERE r.warehouse_id=w.id),
		(SELECT count(*)::int FROM warehouse_ratings r WHERE r.warehouse_id=w.id),
		ARRAY(SELECT i.photo_urls[1] FROM inventory_items i WHERE i.warehouse_id=w.id AND i.status='available' AND i.approval='approved' AND cardinality(i.photo_urls) > 0
			ORDER BY i.created_at DESC LIMIT 4),
		h.weekday, to_char(h.opens, 'HH24:MI'), to_char(h.closes, 'HH24:MI')
		FROM warehouse_hours h JOIN warehouses w ON w.id=h.warehouse_id
		WHERE warehouse_open(w) AND (w.allow_hours OR w.trusted) AND `+warehouseHasCats("w.id", "$1")+` ORDER BY `+promotedLast("warehouse", "w.id")+`, w.name, w.id, h.weekday, h.opens`, cats)
	if err != nil {
		return err
	}
	defer rows.Close()
	out := []WarehouseHours{}
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.ID, &r.Slug, &r.Name, &r.Address, &r.Trusted, &r.LogoURL, &r.RatingAvg, &r.RatingCount, &r.Photos, &r.Weekday, &r.Opens, &r.Closes); err != nil {
			return err
		}
		if len(out) == 0 || out[len(out)-1].ID != r.ID {
			r.WarehouseHours.Hours = []OpenRange{}
			out = append(out, r.WarehouseHours)
		}
		last := &out[len(out)-1]
		last.Hours = append(last.Hours, OpenRange{Weekday: r.Weekday, Opens: r.Opens, Closes: r.Closes})
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return c.JSON(out)
}

// GET /admin/warehouses/:wid/hours
func (s *Server) adminHours(c *fiber.Ctx) error {
	list, err := s.hoursOf(c, scopedWarehouse(c))
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// PUT /admin/warehouses/:wid/hours replaces the whole weekly schedule.
func (s *Server) setHours(c *fiber.Ctx) error {
	if err := s.requireHours(c); err != nil {
		return err
	}
	var in []OpenRange
	if err := c.BodyParser(&in); err != nil {
		return badRequest("send the opening hours as a list")
	}
	if err := validateHours(in); err != nil {
		return err
	}
	wid := scopedWarehouse(c)
	ctx := c.UserContext()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `DELETE FROM warehouse_hours WHERE warehouse_id=$1`, wid); err != nil {
		return err
	}
	for i := range in {
		if _, err := tx.Exec(ctx, `INSERT INTO warehouse_hours(warehouse_id, weekday, opens, closes) VALUES($1,$2,$3::time,$4::time)`, wid, in[i].Weekday, in[i].Opens, in[i].Closes); err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	return s.adminHours(c)
}

func validateHours(in []OpenRange) error {
	perDay := map[int][]OpenRange{}
	for i := range in {
		r := in[i]
		if r.Weekday < 0 || r.Weekday > 6 {
			return badRequest("choose a day of the week")
		}
		o, err1 := time.Parse("15:04", r.Opens)
		cl, err2 := time.Parse("15:04", r.Closes)
		if err1 != nil || err2 != nil {
			return badRequest("times must look like 09:30")
		}
		if !cl.After(o) {
			return badRequest("closing time must be after opening time")
		}
		perDay[r.Weekday] = append(perDay[r.Weekday], r)
	}
	for d := range perDay {
		day := perDay[d]
		if len(day) > maxRangesPerDay {
			return badRequest("at most 3 opening times a day")
		}
		sort.Slice(day, func(i, j int) bool { return day[i].Opens < day[j].Opens })
		for i := 1; i < len(day); i++ {
			if day[i].Opens < day[i-1].Closes {
				return badRequest("opening times on the same day overlap")
			}
		}
	}
	return nil
}
