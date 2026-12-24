package httpapi

import (
	"errors"
	"log"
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
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Warehouse], warehouseSelect+`ORDER BY name`)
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
	in.Slug = strings.ToLower(strings.TrimSpace(in.Slug))
	if len(in.Slug) < 2 || len(in.Slug) > 60 || !slugPattern.MatchString(in.Slug) {
		return badRequest("the web address must be 2-60 lowercase letters, digits and dashes, e.g. old-port-warehouse")
	}
	if err := in.validate(); err != nil {
		return err
	}
	w, err := one(c.UserContext(), s, "warehouse not found", pgx.RowToStructByPos[Warehouse],
		`INSERT INTO warehouses(slug, name, tagline, description, address) VALUES($1,$2,$3,$4,$5)
		RETURNING id::text, slug, name, tagline, description, address, active, notify_requests`, in.Slug, in.Name, in.Tagline, in.Description, in.Address)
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
		`UPDATE warehouses SET active=$2 WHERE id=$1 RETURNING id::text, slug, name, tagline, description, address, active, notify_requests`, id, in.Active)
	if err != nil {
		return err
	}
	return c.JSON(w)
}

type staffAccount struct {
	ID            string    `json:"id"`
	Email         string    `json:"email"`
	Name          string    `json:"name"`
	Role          string    `json:"role"`
	WarehouseID   *string   `json:"warehouse_id"`
	WarehouseName *string   `json:"warehouse_name"`
	CreatedAt     time.Time `json:"created_at"`
}

const staffSelect = `SELECT s.id::text, s.username, s.display_name, s.role, s.warehouse_id::text, w.name, s.created_at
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
	err = s.db.QueryRow(c.UserContext(), `INSERT INTO staff_accounts(username, display_name, password_hash, role, warehouse_id)
		SELECT $1,$2,$3,$5,$4 WHERE NOT EXISTS (SELECT 1 FROM staff_accounts WHERE lower(username)=lower($1)) RETURNING id::text`,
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
