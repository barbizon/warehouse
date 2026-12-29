package httpapi

import (
	"strings"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// setAvatar stores an uploaded profile photo for whoever is signed in.
func (s *Server) setAvatar(c *fiber.Ctx) error {
	cl := currentClaims(c)
	url, err := s.storeImage(c, cl.Subject)
	if err != nil {
		return err
	}
	if err = s.saveAvatar(c, url); err != nil {
		return err
	}
	return c.JSON(fiber.Map{"avatar_url": url})
}

func (s *Server) removeAvatar(c *fiber.Ctx) error {
	if err := s.saveAvatar(c, ""); err != nil {
		return err
	}
	return c.SendStatus(204)
}

func (s *Server) saveAvatar(c *fiber.Ctx, url string) error {
	cl := currentClaims(c)
	table := "staff_accounts"
	if cl.Role == roleVisitor {
		table = "visitors"
	}
	_, err := s.db.Exec(c.UserContext(), `UPDATE `+table+` SET avatar_url=$2 WHERE id=$1`, cl.Subject, url)
	return err
}

// SearchResult holds items for sale and upcoming sales matching the visitor's words.
type SearchResult struct {
	Items  []Item  `json:"items"`
	Events []Event `json:"events"`
}

// search looks for every word of q in available items and upcoming sales of active warehouses.
func (s *Server) search(c *fiber.Ctx) error {
	q := strings.TrimSpace(c.Query("q"))
	if len([]rune(q)) < 2 || len([]rune(q)) > 100 {
		return badRequest("type at least 2 letters")
	}
	words := strings.Fields(strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q))
	patterns := make([]string, len(words))
	for i := range words {
		patterns[i] = "%" + words[i] + "%"
	}
	cats, err := catsParam(c)
	if err != nil {
		return err
	}
	items, err := many(c.UserContext(), s, pgx.RowToStructByPos[Item], itemSelect+`WHERE warehouse_open(w) AND i.status='available'
		AND (SELECT bool_and(i.name || ' ' || i.description ILIKE p) FROM unnest($1::text[]) p)
		AND (cardinality($2::text[])=0 OR i.category=ANY($2::text[]))
		ORDER BY `+promotedLast("item", "i.id")+`, i.created_at DESC LIMIT 40`, patterns, cats)
	if err != nil {
		return err
	}
	events, err := many(c.UserContext(), s, pgx.RowToStructByPos[Event], eventSelect+`WHERE `+upcomingCondition+`
		AND (SELECT bool_and(e.title || ' ' || e.description || ' ' || e.address ILIKE p) FROM unnest($2::text[]) p)
		AND `+warehouseHasCats("e.warehouse_id", "$3")+`
		ORDER BY `+promotedLast("sale", "e.id")+`, e.starts_at LIMIT 10`, visitorID(c), patterns, cats)
	if err != nil {
		return err
	}
	return c.JSON(SearchResult{Items: items, Events: events})
}
