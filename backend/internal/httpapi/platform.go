package httpapi

import (
	"context"
	"errors"
	"log"
	"math/rand/v2"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func logf(format string, args ...any) { log.Printf(format, args...) }

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func (s *Server) platformWarehouses(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Warehouse], warehouseSelect+`WHERE seller_id IS NULL ORDER BY name`)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

func (s *Server) createWarehouse(c *fiber.Ctx) error {
	var in warehouseInput
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := in.validate(); err != nil {
		return err
	}
	slug, err := s.warehouseSlug(c.UserContext(), in.Slug, in.Name)
	if err != nil {
		return err
	}
	in.Slug = slug
	w, err := one(c.UserContext(), s, "warehouse not found", pgx.RowToStructByPos[Warehouse],
		`INSERT INTO warehouses(slug, name, tagline, description, address, `+freePlanCols+`) SELECT $1,$2,$3,$4,$5, `+freePlanVals+`
		RETURNING `+warehouseCols, in.Slug, in.Name, in.Tagline, in.Description, in.Address)
	if isUniqueViolation(err) {
		return fiber.NewError(409, "this web address is already used by another warehouse")
	}
	if err != nil {
		return err
	}
	return c.Status(201).JSON(w)
}

func (s *Server) setWarehouseActive(c *fiber.Ctx) error {
	var in struct {
		Active bool `json:"active"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "warehouse not found")
	}
	w, err := one(c.UserContext(), s, "warehouse not found", pgx.RowToStructByPos[Warehouse],
		`UPDATE warehouses SET active=$2 WHERE id=$1 RETURNING `+warehouseCols, id, in.Active)
	if err != nil {
		return err
	}
	return c.JSON(w)
}

type staffAccount struct {
	ID          string  `json:"id"`
	Email       string  `json:"email"`
	Name        string  `json:"name"`
	Role        string  `json:"role"`
	WarehouseID *string `json:"warehouse_id"`
	// Warehouses: every warehouse an owner runs.
	Warehouses []staffWarehouse `json:"warehouses"`
	// MaxWarehouses: how many warehouses an owner may run (see ownerAllowance).
	MaxWarehouses int       `json:"max_warehouses"`
	CreatedAt     time.Time `json:"created_at"`
	Locked        bool      `json:"locked"`
}

type staffWarehouse struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

const staffSelect = `SELECT s.id::text, s.username, s.display_name, s.role, s.warehouse_id::text,
	COALESCE((SELECT json_agg(json_build_object('id', w2.id::text, 'name', w2.name) ORDER BY sw.created_at)
		FROM staff_warehouses sw JOIN warehouses w2 ON w2.id=sw.warehouse_id WHERE sw.staff_id=s.id), '[]'::json),
	(SELECT CASE WHEN bool_or(w3.trusted) THEN 50 ELSE COALESCE(max(COALESCE(w3.max_warehouses, p.max_warehouses)), 1) END
		FROM staff_warehouses sw JOIN warehouses w3 ON w3.id=sw.warehouse_id CROSS JOIN platform_limits p WHERE sw.staff_id=s.id), s.created_at, s.locked
	FROM staff_accounts s LEFT JOIN warehouses w ON w.id=s.warehouse_id `

func (s *Server) listStaff(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[staffAccount], staffSelect+`ORDER BY s.role DESC, w.name, s.username`)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

func (s *Server) createStaff(c *fiber.Ctx) error {
	var in struct {
		Email       string `json:"email"`
		Name        string `json:"name"`
		Password    string `json:"password"`
		Role        string `json:"role"`
		WarehouseID string `json:"warehouse_id"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	email, err := normalizeEmail(in.Email)
	if err != nil {
		return err
	}
	name, err := requiredText("name", in.Name, 80)
	if err != nil {
		return err
	}
	if err = checkPassword(in.Password, 10); err != nil {
		return err
	}
	if in.Role == "" {
		in.Role = "owner"
	}
	if err = oneOf("role", in.Role, "owner", "superadmin"); err != nil {
		return err
	}
	// A main admin manages every warehouse; an owner manages exactly one.
	var warehouse *string
	if in.Role == "owner" {
		if !isUUID(in.WarehouseID) {
			return badRequest("choose the warehouse this owner manages")
		}
		var exists bool
		if err = s.db.QueryRow(c.UserContext(), `SELECT EXISTS(SELECT 1 FROM warehouses WHERE id=$1)`, in.WarehouseID).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return badRequest("choose the warehouse this owner manages")
		}
		warehouse = &in.WarehouseID
	}
	hash, err := hashPassword(in.Password)
	if err != nil {
		return err
	}
	var id string
	err = s.db.QueryRow(c.UserContext(), `WITH acc AS (INSERT INTO staff_accounts(username, display_name, password_hash, role, warehouse_id)
		SELECT $1,$2,$3,$5,$4 WHERE NOT EXISTS (SELECT 1 FROM staff_accounts WHERE lower(username)=lower($1)) RETURNING id, warehouse_id),
		link AS (INSERT INTO staff_warehouses(staff_id, warehouse_id) SELECT id, warehouse_id FROM acc WHERE warehouse_id IS NOT NULL)
		SELECT id::text FROM acc`,
		email, name, hash, warehouse, in.Role).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) || isUniqueViolation(err) {
		return fiber.NewError(409, "this email is already used by a staff account")
	}
	if err != nil {
		return err
	}
	acc, err := one(c.UserContext(), s, "account not found", pgx.RowToStructByPos[staffAccount], staffSelect+`WHERE s.id=$1`, id)
	if err != nil {
		return err
	}
	return c.Status(201).JSON(acc)
}

// addStaffWarehouse: the main admin gives an owner one more warehouse, within the owner's warehouse limit.
func (s *Server) addStaffWarehouse(c *fiber.Ctx) error {
	id := c.Params("id")
	var in struct {
		WarehouseID string `json:"warehouse_id"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if !isUUID(id) || !isUUID(in.WarehouseID) {
		return fiber.NewError(404, "owner or warehouse not found")
	}
	have, allowed, err := s.ownerAllowance(c.UserContext(), id)
	if err != nil {
		return err
	}
	if have >= allowed {
		return fiber.NewError(403, "this owner reached their warehouse limit")
	}
	tag, err := s.db.Exec(c.UserContext(), `INSERT INTO staff_warehouses(staff_id, warehouse_id)
		SELECT s.id, w.id FROM staff_accounts s, warehouses w WHERE s.id=$1 AND s.role='owner' AND w.id=$2
		ON CONFLICT DO NOTHING`, id, in.WarehouseID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		var linked bool
		if err := s.db.QueryRow(c.UserContext(), `SELECT EXISTS(SELECT 1 FROM staff_warehouses WHERE staff_id=$1 AND warehouse_id=$2)`, id, in.WarehouseID).Scan(&linked); err != nil {
			return err
		}
		if !linked {
			return fiber.NewError(404, "owner or warehouse not found")
		}
	}
	return s.staffJSON(c, id)
}

// removeStaffWarehouse takes a warehouse away from an owner; an owner keeps at least one.
func (s *Server) removeStaffWarehouse(c *fiber.Ctx) error {
	id, wid := c.Params("id"), c.Params("wid")
	if !isUUID(id) || !isUUID(wid) {
		return fiber.NewError(404, "owner or warehouse not found")
	}
	ctx := c.UserContext()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var n int
	if err = tx.QueryRow(ctx, `SELECT count(*) FROM staff_warehouses WHERE staff_id=$1`, id).Scan(&n); err != nil {
		return err
	}
	if n <= 1 {
		return badRequest("an owner needs at least one warehouse")
	}
	tag, err := tx.Exec(ctx, `DELETE FROM staff_warehouses WHERE staff_id=$1 AND warehouse_id=$2`, id, wid)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(404, "owner or warehouse not found")
	}
	// If it was the one they were working on, move them to another of theirs.
	if _, err = tx.Exec(ctx, `UPDATE staff_accounts SET warehouse_id=(SELECT warehouse_id FROM staff_warehouses WHERE staff_id=$1 ORDER BY created_at LIMIT 1)
		WHERE id=$1 AND warehouse_id=$2`, id, wid); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return s.staffJSON(c, id)
}

func (s *Server) staffJSON(c *fiber.Ctx, id string) error {
	acc, err := one(c.UserContext(), s, "account not found", pgx.RowToStructByPos[staffAccount], staffSelect+`WHERE s.id=$1`, id)
	if err != nil {
		return err
	}
	return c.JSON(acc)
}

func (s *Server) resetStaffPassword(c *fiber.Ctx) error {
	var in struct {
		Password string `json:"password"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if err := checkPassword(in.Password, 10); err != nil {
		return err
	}
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "account not found")
	}
	hash, err := hashPassword(in.Password)
	if err != nil {
		return err
	}
	tag, err := s.db.Exec(c.UserContext(), `UPDATE staff_accounts SET password_hash=$2 WHERE id=$1`, id, hash)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(404, "account not found")
	}
	return c.SendStatus(204)
}

func (s *Server) deleteStaff(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "account not found")
	}
	tag, err := s.db.Exec(c.UserContext(), `DELETE FROM staff_accounts WHERE id=$1 AND role='owner'`, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(404, "owner account not found (the main admin cannot be deleted)")
	}
	return c.SendStatus(204)
}

// warehouseSlug returns the given web address, checked, or makes one from the name when none is
// given: latin letters and digits of the name, else "store", with a short random tail if taken.
func (s *Server) warehouseSlug(ctx context.Context, given, name string) (string, error) {
	given = strings.ToLower(strings.TrimSpace(given))
	if given != "" {
		if len(given) < 2 || len(given) > 60 || !slugPattern.MatchString(given) {
			return "", badRequest("the web address must be 2-60 lowercase letters, digits and dashes, e.g. old-port-warehouse")
		}
		return given, nil
	}
	base := strings.Trim(nonSlugChars.ReplaceAllString(strings.ToLower(name), "-"), "-")
	if len(base) < 2 {
		base = "store"
	}
	if len(base) > 40 {
		base = strings.Trim(base[:40], "-")
	}
	slug := base
	for i := 0; i < 5; i++ {
		var taken bool
		if err := s.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM warehouses WHERE slug=$1)`, slug).Scan(&taken); err != nil {
			return "", err
		}
		if !taken && slug != "store" {
			return slug, nil
		}
		slug = base + "-" + randomTail()
	}
	return slug, nil
}

func randomTail() string {
	const letters = "abcdefghijkmnpqrstuvwxyz23456789"
	b := make([]byte, 4)
	for i := range b {
		b[i] = letters[rand.IntN(len(letters))]
	}
	return string(b)
}

// visitorAccount is a registered visitor as the main admin sees it.
type visitorAccount struct {
	ID        string    `json:"id"`
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	CreatedAt time.Time `json:"created_at"`
	Locked    bool      `json:"locked"`
}

// GET /platform/visitors: registered visitors (not the hidden profiles staff act through).
func (s *Server) listVisitors(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[visitorAccount],
		`SELECT id::text, email, display_name, created_at, locked FROM visitors WHERE staff_id IS NULL ORDER BY created_at DESC LIMIT 1000`)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// PATCH /platform/visitors/:id/locked and /platform/staff/:id/locked  {"locked": true}
func (s *Server) setLocked(table string) fiber.Handler {
	return func(c *fiber.Ctx) error {
		id := c.Params("id")
		if !isUUID(id) {
			return fiber.NewError(404, "account not found")
		}
		if table == "staff_accounts" && id == currentStaff(c).ID {
			return badRequest("you cannot lock your own account")
		}
		var in struct {
			Locked bool `json:"locked"`
		}
		if err := parseBody(c, &in); err != nil {
			return err
		}
		tag, err := s.db.Exec(c.UserContext(), `UPDATE `+table+` SET locked=$2 WHERE id=$1`, id, in.Locked)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return fiber.NewError(404, "account not found")
		}
		return c.SendStatus(204)
	}
}
