package httpapi

import (
	"regexp"
	"slices"
	"strings"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// Collection is a subsite: a few item categories under their own name, link and colour.
type Collection struct {
	ID         string   `json:"id"`
	Slug       string   `json:"slug"`
	Name       string   `json:"name"`
	Tagline    string   `json:"tagline"`
	Categories []string `json:"categories"`
	Color      string   `json:"color"`
	Active     bool     `json:"active"`
}

const collectionSelect = `SELECT id::text, slug, name, tagline, categories, color, active FROM collections `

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
		if !slices.Contains(itemCategories, v) {
			return nil, badRequest("unknown category %q", v)
		}
		out = append(out, v)
	}
	return out, nil
}

// warehouseHasCats is the SQL condition "the warehouse has an item for sale in one of the categories" (or no filter).
func warehouseHasCats(idExpr, param string) string {
	return `(cardinality(` + param + `::text[])=0 OR EXISTS (SELECT 1 FROM inventory_items ci WHERE ci.warehouse_id=` + idExpr +
		` AND ci.status='available' AND ci.category=ANY(` + param + `::text[])))`
}

// GET /collections: the active subsites.
func (s *Server) listCollections(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Collection], collectionSelect+`WHERE active ORDER BY created_at`)
	if err != nil {
		return err
	}
	return c.JSON(list)
}

// GET /platform/collections: every subsite, for the main admin.
func (s *Server) platformCollections(c *fiber.Ctx) error {
	list, err := many(c.UserContext(), s, pgx.RowToStructByPos[Collection], collectionSelect+`ORDER BY created_at`)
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
	in.Slug = strings.ToLower(strings.TrimSpace(in.Slug))
	if !collectionSlug.MatchString(in.Slug) {
		return in, badRequest("link name: 2-40 English letters, digits or dashes")
	}
	if in.Tagline = strings.TrimSpace(in.Tagline); len([]rune(in.Tagline)) > 120 {
		return in, badRequest("tagline is too long")
	}
	if len(in.Categories) == 0 {
		return in, badRequest("choose at least one category")
	}
	for i := range in.Categories {
		if !slices.Contains(itemCategories, in.Categories[i]) {
			return in, badRequest("unknown category %q", in.Categories[i])
		}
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
	var taken bool
	if err := s.db.QueryRow(c.UserContext(), `SELECT EXISTS (SELECT 1 FROM collections WHERE slug=$1 AND id::text<>$2)`, in.Slug, id).Scan(&taken); err != nil {
		return err
	}
	if taken {
		return fiber.NewError(409, "this link name is taken")
	}
	status := 200
	if id == "" {
		status = 201
		err = s.db.QueryRow(c.UserContext(), `INSERT INTO collections (slug, name, tagline, categories, color, active) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id::text`,
			in.Slug, in.Name, in.Tagline, in.Categories, in.Color, in.Active).Scan(&id)
	} else {
		err = s.db.QueryRow(c.UserContext(), `UPDATE collections SET slug=$2, name=$3, tagline=$4, categories=$5, color=$6, active=$7 WHERE id=$1 RETURNING id::text`,
			id, in.Slug, in.Name, in.Tagline, in.Categories, in.Color, in.Active).Scan(&id)
	}
	if err == pgx.ErrNoRows {
		return fiber.NewError(404, "collection not found")
	}
	if err != nil {
		return err
	}
	out, err := one(c.UserContext(), s, "collection not found", pgx.RowToStructByPos[Collection], collectionSelect+`WHERE id=$1`, id)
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
		return fiber.NewError(404, "collection not found")
	}
	return s.saveCollection(c, c.Params("id"))
}

// DELETE /platform/collections/:id
func (s *Server) deleteCollection(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "collection not found")
	}
	tag, err := s.db.Exec(c.UserContext(), `DELETE FROM collections WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fiber.NewError(404, "collection not found")
	}
	return c.SendStatus(204)
}
