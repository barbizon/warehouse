package httpapi

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// maxBackupBytes caps an uploaded backup; only the import route accepts a body this large.
const maxBackupBytes = 200 << 20

type backupTable struct {
	name  string
	group string
	key   []string // primary key, used to replace existing rows
	later string   // link that points at a row restored after this one; filled in at the end
}

// backupTables is in restore order: a table comes after everything it needs.
// Queued notifications and the migration list are left out.
var backupTables = []backupTable{
	{name: "plans", group: "settings", key: []string{"key"}},
	{name: "plan_periods", group: "settings", key: []string{"plan_key", "months"}},
	{name: "platform_limits", group: "settings", key: []string{"id"}},
	{name: "site_settings", group: "settings", key: []string{"key"}},
	{name: "notification_settings", group: "settings", key: []string{"kind"}},
	{name: "collections", group: "settings", key: []string{"slug"}},
	{name: "images", group: "photos", key: []string{"id"}},
	{name: "visitors", group: "accounts", key: []string{"id"}, later: "staff_id"},
	{name: "warehouses", group: "warehouses", key: []string{"id"}, later: "seller_id"},
	{name: "staff_accounts", group: "accounts", key: []string{"id"}},
	{name: "staff_warehouses", group: "accounts", key: []string{"staff_id", "warehouse_id"}},
	{name: "warehouse_hours", group: "warehouses", key: []string{"warehouse_id", "weekday", "opens"}},
	{name: "warehouse_ratings", group: "warehouses", key: []string{"warehouse_id", "visitor_id"}},
	{name: "announcements", group: "warehouses", key: []string{"id"}},
	{name: "opening_events", group: "sales", key: []string{"id"}},
	{name: "attendance", group: "sales", key: []string{"event_id", "visitor_id"}},
	{name: "task_plans", group: "warehouses", key: []string{"id"}, later: "event_id"},
	{name: "task_steps", group: "warehouses", key: []string{"id"}},
	{name: "task_updates", group: "warehouses", key: []string{"id"}},
	{name: "inventory_items", group: "items", key: []string{"id"}},
	{name: "item_favorites", group: "items", key: []string{"item_id", "device_id"}},
	{name: "discount_uses", group: "items", key: []string{"id"}},
	{name: "item_requests", group: "questions", key: []string{"id"}},
	{name: "request_replies", group: "questions", key: []string{"request_id", "warehouse_id"}},
	{name: "owner_applications", group: "requests", key: []string{"id"}},
	{name: "plan_requests", group: "requests", key: []string{"id"}},
	{name: "promotions", group: "settings", key: []string{"id"}},
	{name: "push_subscriptions", group: "accounts", key: []string{"endpoint"}},
	{name: "notification_prefs", group: "accounts"},
}

func (s *Server) exportBackup(c *fiber.Ctx) error {
	ctx := c.UserContext()
	// One snapshot, so rows in different files match each other.
	tx, err := s.db.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	for _, t := range backupTables {
		// photos=0 leaves the photos to their own zip.
		if t.name == "images" && c.Query("photos") == "0" {
			continue
		}
		w, err := z.Create(t.name + ".jsonl")
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT to_jsonb(t)::text FROM `+t.name+` t`)
		if err != nil {
			return err
		}
		var line string
		if _, err = pgx.ForEachRow(rows, []any{&line}, func() error {
			_, err := io.WriteString(w, line+"\n")
			return err
		}); err != nil {
			return err
		}
	}
	if err := z.Close(); err != nil {
		return err
	}
	c.Set(fiber.HeaderContentType, "application/zip")
	c.Set(fiber.HeaderContentDisposition, `attachment; filename="warehouse-backup-`+time.Now().UTC().Format("2006-01-02")+`.zip"`)
	c.Set(fiber.HeaderCacheControl, "no-store")
	return c.Send(buf.Bytes())
}

// photosLinkLife is how long the browser has to start a photo download.
const photosLinkLife = time.Minute

func (s *Server) photosSignature(expires string) string {
	mac := hmac.New(sha256.New, []byte(s.cfg.SessionSecret))
	mac.Write([]byte("photos:" + expires))
	return hex.EncodeToString(mac.Sum(nil))
}

// photosLink returns an address that downloads every photo without signing in, for a short time.
func (s *Server) photosLink(c *fiber.Ctx) error {
	var count int
	if err := s.db.QueryRow(c.UserContext(), `SELECT count(*) FROM images`).Scan(&count); err != nil {
		return err
	}
	expires := strconv.FormatInt(time.Now().Add(photosLinkLife).Unix(), 10)
	return c.JSON(fiber.Map{"url": "/api/v1/backup/photos?expires=" + expires + "&sig=" + s.photosSignature(expires), "count": count})
}

// photoFolders names, for each photo, the first place it is used: <warehouse>/items, people, and so on.
const photoFolders = `WITH used(url, folder, rank) AS (
	SELECT unnest(i.photo_urls), w.slug||'/items', 1 FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id
	UNION ALL SELECT unnest(e.photo_urls || e.image_url), w.slug||'/sales', 2 FROM opening_events e JOIN warehouses w ON w.id=e.warehouse_id
	UNION ALL SELECT logo_url, slug||'/logo', 3 FROM warehouses
	UNION ALL SELECT a.image_url, w.slug||'/news', 4 FROM announcements a JOIN warehouses w ON w.id=a.warehouse_id
	UNION ALL SELECT r.photo_url, w.slug||'/answers', 5 FROM request_replies r JOIN warehouses w ON w.id=r.warehouse_id
	UNION ALL SELECT avatar_url, 'people', 6 FROM visitors
	UNION ALL SELECT avatar_url, 'people', 6 FROM staff_accounts)
SELECT i.id::text, i.content_type, i.data, i.created_at,
	coalesce((SELECT folder FROM used WHERE url='/api/v1/images/'||i.id ORDER BY rank LIMIT 1), 'other')
FROM images i ORDER BY i.created_at`

// downloadPhotos sends every photo as an ordinary image file in one zip, in folders by use.
// A file's name is the photo's id, which is what puts it back in place on upload.
func (s *Server) downloadPhotos(c *fiber.Ctx) error {
	expires := c.Query("expires")
	until, err := strconv.ParseInt(expires, 10, 64)
	if err != nil || time.Now().Unix() > until || !hmac.Equal([]byte(c.Query("sig")), []byte(s.photosSignature(expires))) {
		return fiber.NewError(403, "this download link has expired")
	}
	rows, err := s.db.Query(c.UserContext(), photoFolders)
	if err != nil {
		return err
	}
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	var id, contentType, folder string
	var data []byte
	var created time.Time
	if _, err = pgx.ForEachRow(rows, []any{&id, &contentType, &data, &created, &folder}, func() error {
		_, ext, _ := strings.Cut(contentType, "/")
		if ext == "jpeg" {
			ext = "jpg"
		}
		// Photos are compressed already, so they are only stored.
		w, err := z.CreateHeader(&zip.FileHeader{Name: folder + "/" + id + "." + ext, Method: zip.Store, Modified: created})
		if err != nil {
			return err
		}
		_, err = w.Write(data)
		return err
	}); err != nil {
		return err
	}
	if err := z.Close(); err != nil {
		return err
	}
	c.Set(fiber.HeaderContentType, "application/zip")
	c.Set(fiber.HeaderContentDisposition, `attachment; filename="warehouse-photos-`+time.Now().UTC().Format("2006-01-02")+`.zip"`)
	c.Set(fiber.HeaderCacheControl, "no-store")
	return c.Send(buf.Bytes())
}

// backupCount reports one group: rows in the file, rows added or replaced, and rows left out
// because something they depend on is missing or their name or email is already taken.
type backupCount struct {
	Total    int `json:"total"`
	Restored int `json:"restored"`
	Skipped  int `json:"skipped"`
}

// importBackup restores the chosen groups. With dry=1 nothing is kept, which gives the preview.
func (s *Server) importBackup(c *fiber.Ctx) error {
	header, err := c.FormFile("file")
	if err != nil {
		return fiber.NewError(400, "choose a backup file")
	}
	file, err := header.Open()
	if err != nil {
		return err
	}
	defer file.Close()
	z, err := zip.NewReader(file, header.Size)
	if err != nil {
		return fiber.NewError(400, "this is not a backup file")
	}
	groups := strings.Split(c.FormValue("groups"), ",")
	replace := c.FormValue("replace") == "1"
	dry := c.FormValue("dry") == "1"

	ctx := c.UserContext()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	counts := map[string]*backupCount{}
	links := []func() error{}
	found := false
	for _, t := range backupTables {
		f, err := z.Open(t.name + ".jsonl")
		if err != nil {
			continue
		}
		found = true
		if !dry && !slices.Contains(groups, t.group) {
			f.Close()
			continue
		}
		n := counts[t.group]
		if n == nil {
			n = &backupCount{}
			counts[t.group] = n
		}
		later, err := restoreTable(ctx, tx, t, json.NewDecoder(f), replace, n)
		f.Close()
		if err != nil {
			return fmt.Errorf("restore %s: %w", t.name, err)
		}
		links = append(links, later...)
	}
	if !found {
		// Not a full backup: a photos zip.
		if dry || slices.Contains(groups, "photos") {
			n := &backupCount{}
			if err := restorePhotos(ctx, tx, z, replace, n); err != nil {
				return fmt.Errorf("restore photos: %w", err)
			}
			if n.Total > 0 {
				counts["photos"], found = n, true
			}
		}
		if !found {
			return fiber.NewError(400, "this is not a backup file")
		}
	}
	for _, link := range links {
		if err := link(); err != nil {
			return err
		}
	}
	if !dry {
		if err := tx.Commit(ctx); err != nil {
			return err
		}
	}
	return c.JSON(counts)
}

func restoreTable(ctx context.Context, tx pgx.Tx, t backupTable, rows *json.Decoder, replace bool, n *backupCount) ([]func() error, error) {
	columns := map[string]bool{}
	q, err := tx.Query(ctx, `SELECT column_name::text FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=$1`, t.name)
	if err != nil {
		return nil, err
	}
	var column string
	if _, err = pgx.ForEachRow(q, []any{&column}, func() error { columns[column] = true; return nil }); err != nil {
		return nil, err
	}

	var links []func() error
	for {
		var row map[string]json.RawMessage
		if err := rows.Decode(&row); errors.Is(err, io.EOF) {
			return links, nil
		} else if err != nil {
			return nil, fiber.NewError(400, "this is not a backup file")
		}
		n.Total++
		link := row[t.later]
		delete(row, t.later)

		// Only the columns the file has, so an older backup gets the defaults for newer ones.
		var names, updates []string
		for name := range row {
			if !columns[name] {
				continue
			}
			quoted := pgx.Identifier{name}.Sanitize()
			names = append(names, quoted)
			if !slices.Contains(t.key, name) {
				updates = append(updates, quoted+"=EXCLUDED."+quoted)
			}
		}
		conflict := "DO NOTHING"
		if replace && len(t.key) > 0 && len(updates) > 0 {
			conflict = "(" + strings.Join(t.key, ",") + ") DO UPDATE SET " + strings.Join(updates, ",")
		}
		list := strings.Join(names, ",")
		data, err := json.Marshal(row)
		if err != nil {
			return nil, err
		}
		added, err := tryExec(ctx, tx, `INSERT INTO `+t.name+` (`+list+`) SELECT `+list+
			` FROM jsonb_populate_record(NULL::`+t.name+`, $1::jsonb) ON CONFLICT `+conflict, string(data))
		var refused *pgconn.PgError
		if errors.As(err, &refused) && strings.HasPrefix(refused.Code, "23") {
			n.Skipped++
			continue
		}
		if err != nil {
			return nil, err
		}
		n.Restored += int(added)

		if added > 0 && len(link) > 0 && string(link) != "null" {
			var target string
			if err := json.Unmarshal(link, &target); err != nil {
				return nil, err
			}
			id := string(row["id"])
			links = append(links, func() error {
				// The linked row may not have been restored; then the link stays empty.
				_, err := tryExec(ctx, tx, `UPDATE `+t.name+` SET `+t.later+`=$1 WHERE id=$2`, target, strings.Trim(id, `"`))
				var refused *pgconn.PgError
				if errors.As(err, &refused) && strings.HasPrefix(refused.Code, "23") {
					return nil
				}
				return err
			})
		}
	}
}

var photoFileName = regexp.MustCompile(`^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\.[a-z]+$`)

// restorePhotos puts back the files of a photos zip under the ids in their names. Other files are ignored.
func restorePhotos(ctx context.Context, tx pgx.Tx, z *zip.Reader, replace bool, n *backupCount) error {
	conflict := "DO NOTHING"
	if replace {
		conflict = "(id) DO UPDATE SET content_type=EXCLUDED.content_type, data=EXCLUDED.data"
	}
	for _, f := range z.File {
		match := photoFileName.FindStringSubmatch(path.Base(f.Name))
		if match == nil {
			continue
		}
		n.Total++
		r, err := f.Open()
		if err != nil {
			return err
		}
		data, err := io.ReadAll(io.LimitReader(r, maxImageBytes+1))
		r.Close()
		if err != nil {
			return fiber.NewError(400, "this is not a backup file")
		}
		// The same checks as an ordinary upload: the file's content decides its type.
		contentType := http.DetectContentType(data)
		if len(data) > maxImageBytes || !allowedImageTypes[contentType] {
			n.Skipped++
			continue
		}
		tag, err := tx.Exec(ctx, `INSERT INTO images (id, content_type, data, created_at) VALUES ($1,$2,$3,$4) ON CONFLICT `+conflict,
			match[1], contentType, data, f.Modified)
		if err != nil {
			return err
		}
		n.Restored += int(tag.RowsAffected())
	}
	return nil
}

// tryExec runs one statement in a savepoint, so a refused row does not abort the whole restore.
func tryExec(ctx context.Context, tx pgx.Tx, sql string, args ...any) (int64, error) {
	sp, err := tx.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer sp.Rollback(ctx)
	tag, err := sp.Exec(ctx, sql, args...)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), sp.Commit(ctx)
}
