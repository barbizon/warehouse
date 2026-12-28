package httpapi

import (
	"context"
	"errors"
	"log"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"
)

const (
	roleVisitor    = "visitor"
	roleOwner      = "owner"
	roleSuperadmin = "superadmin"
	tokenLifetime  = 14 * 24 * time.Hour
)

type claims struct {
	Role string `json:"role"`
	jwt.RegisteredClaims
}

type staffInfo struct {
	ID          string
	Role        string
	WarehouseID *string
	// Seller: a user without a warehouse acting on their hidden seller warehouse (see sellerScope).
	Seller bool
}

func (s *Server) issueToken(role, userID string) (string, error) {
	now := time.Now()
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims{Role: role, RegisteredClaims: jwt.RegisteredClaims{
		Subject: userID, IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(tokenLifetime)),
	}}).SignedString([]byte(s.cfg.SessionSecret))
}

func (s *Server) parseToken(raw string) (*claims, error) {
	cl := &claims{}
	_, err := jwt.ParseWithClaims(raw, cl, func(*jwt.Token) (any, error) { return []byte(s.cfg.SessionSecret), nil },
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}), jwt.WithExpirationRequired())
	if err != nil || cl.Subject == "" {
		return nil, errors.New("invalid token")
	}
	return cl, nil
}

// optionalAuth records valid claims; a missing or invalid token leaves the request anonymous.
func (s *Server) optionalAuth(c *fiber.Ctx) error {
	header := c.Get(fiber.HeaderAuthorization)
	if raw, ok := strings.CutPrefix(header, "Bearer "); ok && raw != "" {
		if cl, err := s.parseToken(raw); err == nil && s.accountLocked(c, cl) {
			c.Locals("lockedAccount", true)
		} else if err == nil {
			c.Locals("claims", cl)
			// Staff who already asked or marked interest see their own marks on public pages.
			if cl.Role != roleVisitor {
				var id string
				if err := s.db.QueryRow(c.UserContext(), `SELECT id::text FROM visitors WHERE staff_id=$1`, cl.Subject).Scan(&id); err == nil {
					c.Locals("visitorID", id)
				}
			}
		} else {
			c.Locals("badToken", true)
		}
	}
	return c.Next()
}

func currentClaims(c *fiber.Ctx) *claims {
	cl, _ := c.Locals("claims").(*claims)
	return cl
}

// accountLocked: a locked account loses access at once, even with a session that has not expired.
func (s *Server) accountLocked(c *fiber.Ctx, cl *claims) bool {
	table := "staff_accounts"
	if cl.Role == roleVisitor {
		table = "visitors"
	}
	var locked bool
	err := s.db.QueryRow(c.UserContext(), `SELECT locked FROM `+table+` WHERE id=$1`, cl.Subject).Scan(&locked)
	return err == nil && locked
}

func unauthenticated(c *fiber.Ctx) error {
	if c.Locals("lockedAccount") != nil {
		return fiber.NewError(401, "this account is locked")
	}
	if c.Locals("badToken") != nil {
		return fiber.NewError(401, "your session has expired, please sign in again")
	}
	return fiber.NewError(401, "please sign in")
}

func (s *Server) requireAny(c *fiber.Ctx) error {
	if currentClaims(c) == nil {
		return unauthenticated(c)
	}
	return c.Next()
}

func (s *Server) requireVisitor(c *fiber.Ctx) error {
	cl := currentClaims(c)
	if cl == nil {
		return unauthenticated(c)
	}
	if cl.Role == roleVisitor {
		return c.Next()
	}
	id, err := s.staffVisitor(c.UserContext(), cl.Subject)
	if err != nil {
		return err
	}
	c.Locals("visitorID", id)
	return c.Next()
}

// staffVisitor returns the hidden visitor profile staff act through, making it the first time.
func (s *Server) staffVisitor(ctx context.Context, staffID string) (string, error) {
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO visitors(email, display_name, password_hash, staff_id)
		SELECT 'staff:' || id::text, display_name, '!', id FROM staff_accounts WHERE id=$1
		ON CONFLICT (staff_id) DO UPDATE SET display_name=EXCLUDED.display_name
		RETURNING id::text`, staffID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", fiber.NewError(401, "this staff account no longer exists")
	}
	return id, err
}

// requireStaff re-reads the staff account so deleted or reassigned accounts lose access immediately.
func (s *Server) requireStaff(c *fiber.Ctx) error {
	cl := currentClaims(c)
	if cl == nil {
		return unauthenticated(c)
	}
	if cl.Role != roleOwner && cl.Role != roleSuperadmin {
		return fiber.NewError(403, "staff access only")
	}
	st := staffInfo{ID: cl.Subject}
	err := s.db.QueryRow(c.UserContext(), `SELECT role, warehouse_id::text FROM staff_accounts WHERE id=$1`, cl.Subject).Scan(&st.Role, &st.WarehouseID)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(401, "this staff account no longer exists")
	}
	if err != nil {
		return err
	}
	c.Locals("staff", st)
	return c.Next()
}

func currentStaff(c *fiber.Ctx) staffInfo {
	st, _ := c.Locals("staff").(staffInfo)
	return st
}

func (s *Server) requireSuperadmin(c *fiber.Ctx) error {
	if currentStaff(c).Role != roleSuperadmin {
		return fiber.NewError(403, "main admin access only")
	}
	return c.Next()
}

// warehouseScope lets owners act on their own warehouses only; the main admin may act on any.
func (s *Server) warehouseScope(c *fiber.Ctx) error {
	wid := c.Params("wid")
	if !isUUID(wid) {
		return fiber.NewError(404, "warehouse not found")
	}
	st := currentStaff(c)
	var active, own bool
	err := s.db.QueryRow(c.UserContext(), `SELECT active, EXISTS(SELECT 1 FROM staff_warehouses WHERE staff_id=$2 AND warehouse_id=w.id)
		FROM warehouses w WHERE id=$1`, wid, st.ID).Scan(&active, &own)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(404, "warehouse not found")
	}
	if err != nil {
		return err
	}
	if st.Role == roleOwner && !own {
		return fiber.NewError(403, "you can only manage your own warehouse")
	}
	// A disabled warehouse is read-only for its owner; the main admin can still change it.
	if !active && st.Role == roleOwner && c.Method() != fiber.MethodGet {
		return fiber.NewError(403, "this warehouse is disabled")
	}
	c.Locals("wid", wid)
	return c.Next()
}

func scopedWarehouse(c *fiber.Ctx) string { return c.Locals("wid").(string) }

func hashPassword(pw string) (string, error) {
	h, err := bcrypt.GenerateFromPassword([]byte(pw), bcrypt.DefaultCost)
	return string(h), err
}

func (s *Server) register(c *fiber.Ctx) error {
	var in struct {
		Email       string `json:"email"`
		Name        string `json:"name"`
		Password    string `json:"password"`
		AcceptTerms bool   `json:"accept_terms"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	if !in.AcceptTerms {
		return badRequest("please accept the terms and privacy policy")
	}
	email, err := normalizeEmail(in.Email)
	if err != nil {
		return err
	}
	name, err := requiredText("name", in.Name, 80)
	if err != nil {
		return err
	}
	if err = checkPassword(in.Password, 8); err != nil {
		return err
	}
	hash, err := hashPassword(in.Password)
	if err != nil {
		return err
	}
	var id string
	err = s.db.QueryRow(c.UserContext(), `INSERT INTO visitors(email, display_name, password_hash, terms_accepted_at) VALUES($1,$2,$3,now())
		ON CONFLICT (email) DO NOTHING RETURNING id::text`, email, name, hash).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(409, "this email is already registered, please sign in")
	}
	if err != nil {
		return err
	}
	tok, err := s.issueToken(roleVisitor, id)
	if err != nil {
		return err
	}
	return c.Status(201).JSON(fiber.Map{"token": tok, "user": userJSON{ID: id, Name: name, Role: roleVisitor, Email: email}})
}

// login is the one sign-in for everybody: the email decides whether a visitor or a staff account opens.
func (s *Server) login(c *fiber.Ctx) error {
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	var id, name, hash, avatar string
	var locked bool
	err := s.db.QueryRow(c.UserContext(), `SELECT id::text, display_name, password_hash, avatar_url, locked FROM visitors WHERE email=$1`, email).Scan(&id, &name, &hash, &avatar, &locked)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if err == nil && bcrypt.CompareHashAndPassword([]byte(hash), []byte(in.Password)) == nil {
		if locked {
			return fiber.NewError(403, "this account is locked")
		}
		tok, err := s.issueToken(roleVisitor, id)
		if err != nil {
			return err
		}
		return c.JSON(fiber.Map{"token": tok, "user": userJSON{ID: id, Name: name, Role: roleVisitor, Email: email, AvatarURL: avatar}})
	}
	u, staffHash, err := s.staffUser(c.UserContext(), `lower(s.username)=$1`, email)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if err != nil || bcrypt.CompareHashAndPassword([]byte(staffHash), []byte(in.Password)) != nil {
		return fiber.NewError(401, "wrong email or password")
	}
	if s.accountLocked(c, &claims{Role: u.Role, RegisteredClaims: jwt.RegisteredClaims{Subject: u.ID}}) {
		return fiber.NewError(403, "this account is locked")
	}
	tok, err := s.issueToken(u.Role, u.ID)
	if err != nil {
		return err
	}
	return c.JSON(fiber.Map{"token": tok, "user": u})
}

type userJSON struct {
	ID            string  `json:"id"`
	Name          string  `json:"name"`
	Role          string  `json:"role"`
	Email         string  `json:"email,omitempty"`
	WarehouseID   *string `json:"warehouse_id"`
	WarehouseSlug *string `json:"warehouse_slug"`
	// WarehouseActive: false when the main admin disabled the owner's warehouse.
	WarehouseActive *bool  `json:"warehouse_active,omitempty"`
	AvatarURL       string `json:"avatar_url"`
	// Warehouses: every warehouse an owner runs; warehouse_id is the one they work on now.
	Warehouses []ownedWarehouse `json:"warehouses,omitempty"`
	// MaxWarehouses: how many warehouses the owner may run in all.
	MaxWarehouses int `json:"max_warehouses,omitempty"`
}

type ownedWarehouse struct {
	ID     string `json:"id"`
	Slug   string `json:"slug"`
	Name   string `json:"name"`
	Active bool   `json:"active"`
	Logo   string `json:"logo_url"`
}

func (s *Server) staffUser(ctx context.Context, where string, arg any) (userJSON, string, error) {
	var u userJSON
	var hash string
	err := s.db.QueryRow(ctx, `SELECT s.id::text, s.display_name, s.role, s.username, s.warehouse_id::text, w.slug, w.active, s.password_hash, s.avatar_url
		FROM staff_accounts s LEFT JOIN warehouses w ON w.id=s.warehouse_id WHERE `+where, arg).
		Scan(&u.ID, &u.Name, &u.Role, &u.Email, &u.WarehouseID, &u.WarehouseSlug, &u.WarehouseActive, &hash, &u.AvatarURL)
	if err == nil && u.Role == roleOwner {
		u.Warehouses, err = many(ctx, s, pgx.RowToStructByPos[ownedWarehouse], `SELECT w.id::text, w.slug, w.name, w.active, w.logo_url
			FROM staff_warehouses sw JOIN warehouses w ON w.id=sw.warehouse_id WHERE sw.staff_id=$1 ORDER BY sw.created_at, w.name`, u.ID)
		if err == nil {
			_, u.MaxWarehouses, err = s.ownerAllowance(ctx, u.ID)
		}
	}
	return u, hash, err
}

// switchWarehouse: an owner of several warehouses picks the one to work on.
func (s *Server) switchWarehouse(c *fiber.Ctx) error {
	var in struct {
		WarehouseID string `json:"warehouse_id"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	st := currentStaff(c)
	if !isUUID(in.WarehouseID) {
		return fiber.NewError(404, "warehouse not found")
	}
	tag, err := s.db.Exec(c.UserContext(), `UPDATE staff_accounts SET warehouse_id=$2 WHERE id=$1 AND role='owner'
		AND EXISTS(SELECT 1 FROM staff_warehouses WHERE staff_id=$1 AND warehouse_id=$2)`, st.ID, in.WarehouseID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(403, "you can only manage your own warehouse")
	}
	u, _, err := s.staffUser(c.UserContext(), `s.id=$1`, st.ID)
	if err != nil {
		return err
	}
	return c.JSON(u)
}

func (s *Server) me(c *fiber.Ctx) error {
	cl := currentClaims(c)
	if cl.Role == roleVisitor {
		u := userJSON{ID: cl.Subject, Role: roleVisitor}
		err := s.db.QueryRow(c.UserContext(), `SELECT email, display_name, avatar_url FROM visitors WHERE id=$1 AND staff_id IS NULL`, cl.Subject).Scan(&u.Email, &u.Name, &u.AvatarURL)
		if errors.Is(err, pgx.ErrNoRows) {
			return fiber.NewError(401, "this account no longer exists")
		}
		if err != nil {
			return err
		}
		return c.JSON(u)
	}
	u, _, err := s.staffUser(c.UserContext(), `s.id=$1`, cl.Subject)
	if errors.Is(err, pgx.ErrNoRows) {
		return fiber.NewError(401, "this account no longer exists")
	}
	if err != nil {
		return err
	}
	return c.JSON(u)
}

func (s *Server) changePassword(c *fiber.Ctx) error {
	var in struct {
		Current string `json:"current_password"`
		New     string `json:"new_password"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	cl := currentClaims(c)
	table, minLen := "staff_accounts", 10
	if cl.Role == roleVisitor {
		table, minLen = "visitors", 8
	}
	if err := checkPassword(in.New, minLen); err != nil {
		return err
	}
	var hash string
	if err := s.db.QueryRow(c.UserContext(), `SELECT password_hash FROM `+table+` WHERE id=$1`, cl.Subject).Scan(&hash); err != nil {
		return fiber.NewError(401, "this account no longer exists")
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(in.Current)) != nil {
		return fiber.NewError(400, "the current password is wrong")
	}
	newHash, err := hashPassword(in.New)
	if err != nil {
		return err
	}
	if _, err = s.db.Exec(c.UserContext(), `UPDATE `+table+` SET password_hash=$2 WHERE id=$1`, cl.Subject, newHash); err != nil {
		return err
	}
	return c.SendStatus(204)
}

// EnsureSuperadmin creates the main admin from ADMIN_USERNAME/ADMIN_PASSWORD when it does not exist yet.
// An existing account keeps its password: change it in the app.
func (s *Server) EnsureSuperadmin(ctx context.Context) error {
	if s.cfg.AdminPassword == "" {
		log.Printf("ADMIN_PASSWORD not set: main admin account not bootstrapped")
		return nil
	}
	hash, err := hashPassword(s.cfg.AdminPassword)
	if err != nil {
		return err
	}
	tag, err := s.db.Exec(ctx, `INSERT INTO staff_accounts(username, display_name, password_hash, role)
		VALUES($1, 'Main admin', $2, 'superadmin') ON CONFLICT (username) DO NOTHING`, s.cfg.AdminUsername, hash)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 1 {
		log.Printf("created main admin account %q", s.cfg.AdminUsername)
	}
	return nil
}

// deleteAccount removes a visitor's own account after checking the password. Their questions,
// interest marks and notification subscriptions go with it (ON DELETE CASCADE).
func (s *Server) deleteAccount(c *fiber.Ctx) error {
	var in struct {
		Password string `json:"password"`
	}
	if err := parseBody(c, &in); err != nil {
		return err
	}
	cl := currentClaims(c)
	if cl.Role != roleVisitor {
		return fiber.NewError(403, "staff accounts are removed by the main admin")
	}
	var hash string
	if err := s.db.QueryRow(c.UserContext(), `SELECT password_hash FROM visitors WHERE id=$1`, cl.Subject).Scan(&hash); err != nil {
		return fiber.NewError(401, "this account no longer exists")
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(in.Password)) != nil {
		return fiber.NewError(400, "the password is wrong")
	}
	if _, err := s.db.Exec(c.UserContext(), `DELETE FROM visitors WHERE id=$1`, cl.Subject); err != nil {
		return err
	}
	return c.SendStatus(204)
}
