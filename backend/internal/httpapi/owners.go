package httpapi

import (
	"context"
	"errors"
	"log"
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
	// DeclineReason is shown to the applicant only when ReasonSent.
	DeclineReason string `json:"decline_reason"`
	ReasonSent    bool   `json:"reason_sent"`
}

const applicationSelect = `SELECT a.id::text, a.store_name, a.note, a.status, a.created_at, a.decided_at, v.display_name, v.email, a.decline_reason, a.reason_sent
	FROM owner_applications a JOIN visitors v ON v.id=a.visitor_id `

// ownerAllowance: how many warehouses the owner runs and how many they may run in all
// (the highest limit among their warehouses; a trusted warehouse lifts it to the maximum).
func (s *Server) ownerAllowance(ctx context.Context, staffID string) (have, allowed int, err error) {
	var trusted bool
	err = s.db.QueryRow(ctx, `SELECT count(*), COALESCE(bool_or(w.trusted), false), COALESCE(max(COALESCE(w.max_warehouses, p.max_warehouses)), 1)
		FROM staff_warehouses sw JOIN warehouses w ON w.id=sw.warehouse_id CROSS JOIN platform_limits p WHERE sw.staff_id=$1`, staffID).
		Scan(&have, &trusted, &allowed)
	if trusted {
		allowed = maxWarehouses
	}
	return have, allowed, err
}

// applyForStore: a signed-in visitor asks to become a warehouse owner, or an owner asks for one more
// warehouse within their limit. One open request at a time.
func (s *Server) applyForStore(c *fiber.Ctx) error {
	cl := currentClaims(c)
	ctx := c.UserContext()
	applicant := cl.Subject
	switch cl.Role {
	case roleSuperadmin:
		return fiber.NewError(403, "the main admin opens warehouses directly")
	case roleOwner:
		have, allowed, err := s.ownerAllowance(ctx, cl.Subject)
		if err != nil {
			return err
		}
		if have >= allowed {
			return fiber.NewError(403, "your plan allows no more warehouses")
		}
		if applicant, err = s.staffVisitor(ctx, cl.Subject); err != nil {
			return err
		}
	}
	var in struct {
		StoreName string `json:"store_name"`
		Note      string `json:"note"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	name, err := requiredText("warehouse name", in.StoreName, 80)
	if err != nil {
		return err
	}
	note, err := optionalText("note", in.Note, 1000)
	if err != nil {
		return err
	}
	var id string
	err = s.db.QueryRow(ctx, `INSERT INTO owner_applications(visitor_id, store_name, note) VALUES($1,$2,$3) RETURNING id::text`, applicant, name, note).Scan(&id)
	if isUniqueViolation(err) {
		return fiber.NewError(409, "you already have a warehouse request waiting")
	}
	if err != nil {
		return err
	}
	admins, err := many(ctx, s, pgx.RowTo[string], `SELECT id::text FROM staff_accounts WHERE role='superadmin'`)
	if err == nil && s.notifyOn(ctx, "warehouse_request") {
		err = s.enqueueStaff(ctx, "warehouse_request", admins, pushPayload{URL: "/#/admin?tab=warehouses", Text: map[string]pushText{
			"en": {Title: "New warehouse request", Body: name},
			"he": {Title: "בקשה חדשה לפתיחת מחסן", Body: name},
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

// myStoreApplication returns the signed-in person's latest warehouse request, or null.
func (s *Server) myStoreApplication(c *fiber.Ctx) error {
	cl := currentClaims(c)
	if cl.Role == roleSuperadmin {
		return c.JSON(nil)
	}
	where := `WHERE a.visitor_id=$1`
	if cl.Role == roleOwner {
		where = `WHERE a.visitor_id=(SELECT id FROM visitors WHERE staff_id=$1)`
	}
	a, err := one(c.UserContext(), s, "none", pgx.RowToStructByPos[OwnerApplication], applicationSelect+where+` ORDER BY a.created_at DESC LIMIT 1`, cl.Subject)
	var fe *fiber.Error
	if errors.As(err, &fe) && fe.Code == 404 {
		return c.JSON(nil)
	}
	if err != nil {
		return err
	}
	if !a.ReasonSent {
		a.DeclineReason = ""
	}
	return c.JSON(a)
}

// storeApplications: the waiting requests, or with ?decided=1 the answered ones, newest first.
func (s *Server) storeApplications(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[OwnerApplication], applicationSelect+decidedFilter(c, "a"))
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// approveStoreApplication creates the warehouse and turns the visitor into its owner, keeping their
// email and password. Their questions and interest marks stay, on the owner's linked visitor profile.
// An owner who applied gets the new warehouse added to the ones they already run.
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
	ctx := c.UserContext()
	slug, err := s.warehouseSlug(ctx, in.Slug, name)
	if err != nil {
		return err
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var visitorID, email, display, hash, avatar, note string
	var ownerID *string
	err = tx.QueryRow(ctx, `SELECT v.id::text, v.email, v.display_name, v.password_hash, v.avatar_url, a.note, v.staff_id::text
		FROM owner_applications a JOIN visitors v ON v.id=a.visitor_id WHERE a.id=$1 AND a.status='pending' FOR UPDATE OF a`, id).
		Scan(&visitorID, &email, &display, &hash, &avatar, &note, &ownerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(404, "this request was already handled")
	}
	if err != nil {
		return err
	}
	if ownerID != nil {
		return s.addOwnerWarehouse(c, tx, id, *ownerID, slug, name, note)
	}
	var exists bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM staff_accounts WHERE lower(username)=lower($1))`, email).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return fiber.NewError(409, "this email is already used by a staff account")
	}
	var warehouseID string
	err = tx.QueryRow(ctx, `INSERT INTO warehouses(slug, name, description, `+freePlanCols+`) SELECT $1,$2,$3, `+freePlanVals+` RETURNING id::text`, slug, name, note).Scan(&warehouseID)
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
	// Items posted before opening a warehouse move into it.
	for _, q := range []string{
		`UPDATE inventory_items SET warehouse_id=$2 WHERE warehouse_id=(SELECT id FROM warehouses WHERE seller_id=$1)`,
		`UPDATE item_requests SET warehouse_id=$2 WHERE warehouse_id=(SELECT id FROM warehouses WHERE seller_id=$1)`,
		`UPDATE request_replies SET warehouse_id=$2 WHERE warehouse_id=(SELECT id FROM warehouses WHERE seller_id=$1)`,
	} {
		if _, err = tx.Exec(ctx, q, visitorID, warehouseID); err != nil {
			return err
		}
	}
	if _, err = tx.Exec(ctx, `DELETE FROM warehouses WHERE seller_id=$1`, visitorID); err != nil {
		return err
	}
	// The visitor row becomes the owner's hidden visitor profile: sign-in now finds the owner account.
	if _, err = tx.Exec(ctx, `INSERT INTO staff_warehouses(staff_id, warehouse_id) VALUES($1,$2)`, staffID, warehouseID); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE visitors SET email=$3, password_hash='!', staff_id=$2 WHERE id=$1`, visitorID, staffID, "staff:"+staffID); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE owner_applications SET status='approved', warehouse_id=$2, decided_at=now() WHERE id=$1`, id, warehouseID); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	if !s.notifyOn(ctx, "warehouse_approved") {
		// switched off by the main admin
	} else if err = s.enqueue(ctx, "warehouse_approved", []string{visitorID}, pushPayload{URL: "/#/login", Text: map[string]pushText{
		"en": {Title: "Your warehouse is open", Body: name + " — sign in again to manage it"},
		"he": {Title: "המחסן שלך נפתח", Body: name + " — היכנסו שוב כדי לנהל אותה"},
	}}); err != nil {
		log.Printf("store request %s: notify owner: %v", id, err)
	}
	return c.Status(201).JSON(fiber.Map{"warehouse_id": warehouseID, "slug": slug})
}

// addOwnerWarehouse approves an owner's request for one more warehouse.
func (s *Server) addOwnerWarehouse(c *fiber.Ctx, tx pgx.Tx, appID, ownerID, slug, name, note string) error {
	ctx := c.UserContext()
	have, allowed, err := s.ownerAllowance(ctx, ownerID)
	if err != nil {
		return err
	}
	if have >= allowed {
		return fiber.NewError(403, "this owner reached their warehouse limit")
	}
	var warehouseID string
	err = tx.QueryRow(ctx, `INSERT INTO warehouses(slug, name, description, `+freePlanCols+`) SELECT $1,$2,$3, `+freePlanVals+` RETURNING id::text`, slug, name, note).Scan(&warehouseID)
	if isUniqueViolation(err) {
		return fiber.NewError(409, "this web address is already used by another warehouse")
	}
	if err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO staff_warehouses(staff_id, warehouse_id) VALUES($1,$2)`, ownerID, warehouseID); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE owner_applications SET status='approved', warehouse_id=$2, decided_at=now() WHERE id=$1`, appID, warehouseID); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	if !s.notifyOn(ctx, "warehouse_approved") {
		// switched off by the main admin
	} else if err = s.enqueueStaff(ctx, "warehouse_approved", []string{ownerID}, pushPayload{URL: "/#/admin", Text: map[string]pushText{
		"en": {Title: "Your new warehouse is open", Body: name},
		"he": {Title: "המחסן החדש שלך נפתח", Body: name},
	}}); err != nil {
		log.Printf("store request %s: notify owner: %v", appID, err)
	}
	return c.Status(201).JSON(fiber.Map{"warehouse_id": warehouseID, "slug": slug})
}

func (s *Server) declineStoreApplication(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "request not found")
	}
	reason, send, err := readDecline(c)
	if err != nil {
		return err
	}
	ctx := c.UserContext()
	var visitorID, name string
	var staffID *string
	err = s.db.QueryRow(ctx, `UPDATE owner_applications a SET status='declined', decided_at=now(), decline_reason=$2, reason_sent=$3 FROM visitors v
		WHERE a.id=$1 AND a.status='pending' AND v.id=a.visitor_id RETURNING v.id::text, v.staff_id::text, a.store_name`, id, reason, send).Scan(&visitorID, &staffID, &name)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(404, "this request was already handled")
	}
	if err != nil {
		return err
	}
	if s.notifyOn(ctx, "warehouse_approved") {
		body := declineBody(name, reason, send)
		payload := pushPayload{URL: "/#/account", Text: map[string]pushText{
			"en": {Title: "Your warehouse request was declined", Body: body},
			"he": {Title: "הבקשה לפתיחת מחסן נדחתה", Body: body},
		}}
		if staffID != nil {
			err = s.enqueueStaff(ctx, "warehouse_approved", []string{*staffID}, payload)
		} else {
			err = s.enqueue(ctx, "warehouse_approved", []string{visitorID}, payload)
		}
		if err != nil {
			log.Printf("store request %s: notify applicant: %v", id, err)
		}
	}
	return c.SendStatus(204)
}

// readDecline reads the optional {reason, send_reason} of a decline.
func readDecline(c *fiber.Ctx) (string, bool, error) {
	var in struct {
		Reason     string `json:"reason"`
		SendReason bool   `json:"send_reason"`
	}
	if len(c.Body()) > 0 {
		if err := parseBody(c, &in); err != nil {
			return "", false, err
		}
	}
	reason, err := optionalText("reason", in.Reason, 500)
	return reason, in.SendReason && reason != "", err
}

func declineBody(name, reason string, send bool) string {
	if send {
		return name + " — " + reason
	}
	return name
}

// decidedFilter: the waiting requests of table alias t, or with ?decided=1 the last 100 answered ones.
func decidedFilter(c *fiber.Ctx, t string) string {
	if c.Query("decided") == "1" {
		return "WHERE " + t + ".status<>'pending' ORDER BY " + t + ".decided_at DESC LIMIT 100"
	}
	return "WHERE " + t + ".status='pending' ORDER BY " + t + ".created_at"
}
