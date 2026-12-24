package httpapi

import (
	"errors"
	"log"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// OwnerApplication is a visitor's request to open a store on the site.
type OwnerApplication struct {
	ID           string     `json:"id"`
	StoreName    string     `json:"store_name"`
	Note         string     `json:"note"`
	Status       string     `json:"status"`
	CreatedAt    time.Time  `json:"created_at"`
	DecidedAt    *time.Time `json:"decided_at"`
	VisitorName  string     `json:"visitor_name"`
	VisitorEmail string     `json:"visitor_email"`
}

const applicationSelect = `SELECT a.id::text, a.store_name, a.note, a.status, a.created_at, a.decided_at, v.display_name, v.email
	FROM owner_applications a JOIN visitors v ON v.id=a.visitor_id `

// applyForStore: a signed-in visitor asks to become a store owner. One open request at a time.
func (s *Server) applyForStore(c *fiber.Ctx) error {
	cl := currentClaims(c)
	if cl.Role != roleVisitor {
		return fiber.NewError(403, "you already manage a warehouse")
	}
	var in struct {
		StoreName string `json:"store_name"`
		Note      string `json:"note"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	name, err := requiredText("store name", in.StoreName, 80)
	if err != nil {
		return err
	}
	note, err := optionalText("note", in.Note, 1000)
	if err != nil {
		return err
	}
	ctx := c.UserContext()
	var id string
	err = s.db.QueryRow(ctx, `INSERT INTO owner_applications(visitor_id, store_name, note) VALUES($1,$2,$3) RETURNING id::text`, cl.Subject, name, note).Scan(&id)
	if isUniqueViolation(err) {
		return fiber.NewError(409, "you already have a store request waiting")
	}
	if err != nil {
		return err
	}
	admins, err := many(ctx, s, pgx.RowTo[string], `SELECT id::text FROM staff_accounts WHERE role='superadmin'`)
	if err == nil {
		err = s.enqueueStaff(ctx, admins, pushPayload{URL: "/#/admin", Text: map[string]pushText{
			"en": {Title: "New store request", Body: name},
			"he": {Title: "בקשה חדשה לפתיחת חנות", Body: name},
		}})
	}
	if err != nil {
		log.Printf("store request %s: notify admins: %v", id, err)
	}
	a, err := one(ctx, s, "request not found", pgx.RowToStructByPos[OwnerApplication], applicationSelect+`WHERE a.id=$1`, id)
	if err != nil {
		return err
	}
	return c.Status(201).JSON(a)
}

// myStoreApplication returns the visitor's latest store request, or null.
func (s *Server) myStoreApplication(c *fiber.Ctx) error {
	cl := currentClaims(c)
	if cl.Role != roleVisitor {
		return c.JSON(nil)
	}
	a, err := one(c.UserContext(), s, "none", pgx.RowToStructByPos[OwnerApplication], applicationSelect+`WHERE a.visitor_id=$1 ORDER BY a.created_at DESC LIMIT 1`, cl.Subject)
	var fe *fiber.Error
	if errors.As(err, &fe) && fe.Code == 404 {
		return c.JSON(nil)
	}
	if err != nil {
		return err
	}
	return c.JSON(a)
}

func (s *Server) storeApplications(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[OwnerApplication], applicationSelect+`WHERE a.status='pending' ORDER BY a.created_at`)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// approveStoreApplication creates the warehouse and turns the visitor into its owner, keeping their
// email and password. Their questions and interest marks stay, on the owner's linked visitor profile.
func (s *Server) approveStoreApplication(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "request not found")
	}
	var in struct {
		Name string `json:"name"`
		Slug string `json:"slug"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	name, err := requiredText("name", in.Name, 80)
	if err != nil {
		return err
	}
	slug := strings.ToLower(strings.TrimSpace(in.Slug))
	if len(slug) < 2 || len(slug) > 60 || !slugPattern.MatchString(slug) {
		return badRequest("the web address must be 2-60 lowercase letters, digits and dashes, e.g. old-port-warehouse")
	}
	ctx := c.UserContext()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var visitorID, email, display, hash, avatar string
	err = tx.QueryRow(ctx, `SELECT v.id::text, v.email, v.display_name, v.password_hash, v.avatar_url
		FROM owner_applications a JOIN visitors v ON v.id=a.visitor_id WHERE a.id=$1 AND a.status='pending' FOR UPDATE OF a`, id).
		Scan(&visitorID, &email, &display, &hash, &avatar)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(404, "this request was already handled")
	}
	if err != nil {
		return err
	}
	var exists bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM staff_accounts WHERE lower(username)=lower($1))`, email).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return fiber.NewError(409, "this email is already used by a staff account")
	}
	var warehouseID string
	err = tx.QueryRow(ctx, `INSERT INTO warehouses(slug, name) VALUES($1,$2) RETURNING id::text`, slug, name).Scan(&warehouseID)
	if isUniqueViolation(err) {
		return fiber.NewError(409, "this web address is already used by another warehouse")
	}
	if err != nil {
		return err
	}
	var staffID string
	if err = tx.QueryRow(ctx, `INSERT INTO staff_accounts(username, display_name, password_hash, role, warehouse_id, avatar_url)
		VALUES($1,$2,$3,'owner',$4,$5) RETURNING id::text`, email, display, hash, warehouseID, avatar).Scan(&staffID); err != nil {
		return err
	}
	// The visitor row becomes the owner's hidden visitor profile: sign-in now finds the owner account.
	if _, err = tx.Exec(ctx, `UPDATE visitors SET email=$3, password_hash='!', staff_id=$2 WHERE id=$1`, visitorID, staffID, "staff:"+staffID); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE owner_applications SET status='approved', warehouse_id=$2, decided_at=now() WHERE id=$1`, id, warehouseID); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	if err = s.enqueue(ctx, []string{visitorID}, pushPayload{URL: "/#/login", Text: map[string]pushText{
		"en": {Title: "Your store is open", Body: name + " — sign in again to manage it"},
		"he": {Title: "החנות שלך נפתחה", Body: name + " — היכנסו שוב כדי לנהל אותה"},
	}}); err != nil {
		log.Printf("store request %s: notify owner: %v", id, err)
	}
	return c.Status(201).JSON(fiber.Map{"warehouse_id": warehouseID, "slug": slug})
}

func (s *Server) declineStoreApplication(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "request not found")
	}
	tag, err := s.db.Exec(c.UserContext(), `UPDATE owner_applications SET status='declined', decided_at=now() WHERE id=$1 AND status='pending'`, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(404, "this request was already handled")
	}
	return c.SendStatus(204)
}
