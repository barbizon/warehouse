package httpapi

import (
	"context"
	"regexp"
	"strings"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// Collection is a managed category: items are posted into it, and it can have its own page and colour.
// Active means its page is shown on the site.
type Collection struct {
	ID      string `json:"id"`
	Slug    string `json:"slug"`
	Name    string `json:"name"`
	NameEn  string `json:"name_en"`
	Tagline string `json:"tagline"`
	Color   string `json:"color"`
	Active  bool   `json:"active"`
}

const collectionSelect = `SELECT id::text, slug, name, name_en, tagline, color, active FROM collections `

// noCategory is what an item saved without a category gets.
const noCategory = "unspecified"

var (
	collectionSlug = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,39}$`)
	colorPattern   = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
)

// catsParam reads ?cats=kitchen,decor; empty means every category.
func catsParam(c *fiber.Ctx) ([]string, error) {
	out := []string{}
	for _, v := range strings.Split(c.Query("cats"), ",") {
		if v = strings.TrimSpace(v); v == "" {
			continue
		}
		if !collectionSlug.MatchString(v) {
			return nil, badRequest("unknown category %q", v)
		}
		out = append(out, v)
	}
	return out, nil
}

// warehouseHasCats is the SQL condition "the warehouse has an item in one of the categories" (or no filter).
func warehouseHasCats(idExpr, param string) string {
	return `(cardinality(` + param + `::text[])=0 OR EXISTS (SELECT 1 FROM inventory_items ci WHERE ci.warehouse_id=` + idExpr +
		` AND ci.approval='approved' AND ci.category=ANY(` + param + `::text[])))`
}

// checkCategory accepts a managed category or "unspecified".
func (s *Server) checkCategory(ctx context.Context, slug string) error {
	if slug == noCategory {
		return nil
	}
	var ok bool
	if err := s.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM collections WHERE slug=$1)`, slug).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return badRequest("unknown category %q", slug)
	}
	return nil
}

// GET /collections: every category in order; the site shows pages only for the active ones.
func (s *Server) listCollections(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Collection], collectionSelect+`ORDER BY sort, created_at`)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

func parseCollection(c *fiber.Ctx) (Collection, error) {
	var in Collection
	if err := parseBody(c, &in); err != nil {
		return in, err
	}
	var err error
	if in.Name, err = requiredText("name", in.Name, 60); err != nil {
		return in, err
	}
	if in.NameEn, err = requiredText("English name", in.NameEn, 60); err != nil {
		return in, err
	}
	in.Slug = strings.ToLower(strings.TrimSpace(in.Slug))
	if !collectionSlug.MatchString(in.Slug) || in.Slug == noCategory {
		return in, badRequest("link name: 2-40 English letters, digits or dashes")
	}
	if in.Tagline = strings.TrimSpace(in.Tagline); len([]rune(in.Tagline)) > 120 {
		return in, badRequest("tagline is too long")
	}
	if !colorPattern.MatchString(in.Color) {
		return in, badRequest("colour must look like #a1b2c3")
	}
	return in, nil
}

func (s *Server) saveCollection(c *fiber.Ctx, id string) error {
	in, err := parseCollection(c)
	if err != nil {
		return err
	}
	ctx := c.UserContext()
	var taken bool
	if err := s.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM collections WHERE slug=$1 AND id::text<>$2)`, in.Slug, id).Scan(&taken); err != nil {
		return err
	}
	if taken {
		return fiber.NewError(409, "this link name is taken")
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	status := 200
	if id == "" {
		status = 201
		err = tx.QueryRow(ctx, `INSERT INTO collections (slug, name, name_en, tagline, color, active, sort)
			VALUES ($1,$2,$3,$4,$5,$6,(SELECT COALESCE(max(sort),0)+1 FROM collections)) RETURNING id::text`,
			in.Slug, in.Name, in.NameEn, in.Tagline, in.Color, in.Active).Scan(&id)
	} else {
		var old string
		if err = tx.QueryRow(ctx, `SELECT slug FROM collections WHERE id=$1`, id).Scan(&old); err == nil && old != in.Slug {
			// A new link name: the items follow their category.
			_, err = tx.Exec(ctx, `UPDATE inventory_items SET category=$2 WHERE category=$1`, old, in.Slug)
		}
		if err == nil {
			_, err = tx.Exec(ctx, `UPDATE collections SET slug=$2, name=$3, name_en=$4, tagline=$5, color=$6, active=$7 WHERE id=$1`,
				id, in.Slug, in.Name, in.NameEn, in.Tagline, in.Color, in.Active)
		}
	}
	if err == pgx.ErrNoRows {
		return fiber.NewError(404, "category not found")
	}
	if err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	out, err := one(ctx, s, "category not found", pgx.RowToStructByPos[Collection], collectionSelect+`WHERE id=$1`, id)
	if err != nil {
		return err
	}
	return c.Status(status).JSON(out)
}

// POST /platform/collections
func (s *Server) createCollection(c *fiber.Ctx) error { return s.saveCollection(c, "") }

// PUT /platform/collections/:id
func (s *Server) updateCollection(c *fiber.Ctx) error {
	if !isUUID(c.Params("id")) {
		return fiber.NewError(404, "category not found")
	}
	return s.saveCollection(c, c.Params("id"))
}

// DELETE /platform/collections/:id; its items become "no category".
func (s *Server) deleteCollection(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "category not found")
	}
	ctx := c.UserContext()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var slug string
	if err := tx.QueryRow(ctx, `DELETE FROM collections WHERE id=$1 RETURNING slug`, id).Scan(&slug); err != nil {
		if err == pgx.ErrNoRows {
			return fiber.NewError(404, "category not found")
		}
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE inventory_items SET category=$2 WHERE category=$1`, slug, noCategory); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	return c.SendStatus(204)
}
