package httpapi

import (
	"bytes"
	"fmt"
	"html/template"
	"strings"
	"unicode/utf8"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
)

// Share pages: Facebook, WhatsApp and the like read the page behind a link to build its preview, and they
// ignore the "#/item/…" part of the site's own links. These pages carry the item's or sale's photo, title
// and description as Open Graph tags, and send people on to the real page.
var sharePage = template.Must(template.New("share").Parse(`<!DOCTYPE html>
<html lang="he" dir="rtl"><head>
<meta charset="utf-8">
<title>{{.Title}}</title>
<meta property="og:type" content="website">
<meta property="og:title" content="{{.Title}}">
<meta property="og:description" content="{{.Description}}">
{{if .Image}}<meta property="og:image" content="{{.Image}}">{{end}}
<meta property="og:url" content="{{.Self}}">
<meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0; url={{.Target}}">
</head><body><a href="{{.Target}}">{{.Title}}</a></body></html>`))

type shareData struct{ Title, Description, Image, Self, Target string }

func (s *Server) publicBase(c *fiber.Ctx) string {
	if s.cfg.Production() {
		return "https://" + c.Hostname()
	}
	return c.BaseURL()
}

func (s *Server) siteURL() string {
	if len(s.cfg.CORSOrigins) > 0 {
		return strings.TrimRight(s.cfg.CORSOrigins[0], "/")
	}
	return ""
}

func shorten(v string, max int) string {
	v = strings.Join(strings.Fields(v), " ")
	if utf8.RuneCountInString(v) <= max {
		return v
	}
	return string([]rune(v)[:max-1]) + "…"
}

func (s *Server) renderShare(c *fiber.Ctx, d shareData, photo string) error {
	base := s.publicBase(c)
	if photo != "" {
		if strings.HasPrefix(photo, "/") {
			photo = base + photo
		}
		d.Image = photo
	}
	d.Self = base + c.OriginalURL()
	var buf bytes.Buffer
	if err := sharePage.Execute(&buf, d); err != nil {
		return err
	}
	c.Set("Cache-Control", "public, max-age=300")
	c.Type("html", "utf-8")
	return c.Send(buf.Bytes())
}

// GET /share/item/:id
func (s *Server) shareItem(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "item not found")
	}
	it, err := one(c.UserContext(), s, "item not found", pgx.RowToStructByPos[Item], itemSelect+`WHERE i.id=$1 AND warehouse_open(w) AND i.approval='approved'`, id)
	if err != nil {
		return err
	}
	title := it.Name
	if it.Price != nil && it.Status != "sold" {
		title = fmt.Sprintf("%s · %g ₪", it.Name, *it.Price)
	}
	desc := shorten(it.Description, 180)
	if desc == "" {
		desc = it.WarehouseName
	}
	photo := ""
	if len(it.PhotoURLs) > 0 {
		photo = it.PhotoURLs[0]
	}
	return s.renderShare(c, shareData{Title: title, Description: desc, Target: s.siteURL() + "/#/item/" + it.ID}, photo)
}

// GET /share/sale/:id
func (s *Server) shareSale(c *fiber.Ctx) error {
	id := c.Params("id")
	if !isUUID(id) {
		return fiber.NewError(404, "opening not found")
	}
	ev, err := one(c.UserContext(), s, "opening not found", pgx.RowToStructByPos[Event],
		eventSelect+`WHERE e.id=$2 AND e.status IN ('published','cancelled') AND warehouse_open(w)`, (*string)(nil), id)
	if err != nil {
		return err
	}
	desc := shorten(ev.Description, 180)
	if desc == "" {
		desc = ev.WarehouseName
	}
	photo := ev.ImageURL
	if photo == "" && len(ev.PhotoURLs) > 0 {
		photo = ev.PhotoURLs[0]
	}
	return s.renderShare(c, shareData{Title: ev.Title, Description: desc, Target: s.siteURL() + "/#/sale/" + ev.ID}, photo)
}
