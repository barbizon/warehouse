package httpapi

import (
	"archive/zip"
	"bytes"
	"context"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/jackc/pgx/v5"
)

func (e *env) importBackup(token string, backup []byte, fields map[string]string) map[string]backupCount {
	e.t.Helper()
	var body bytes.Buffer
	m := multipart.NewWriter(&body)
	w, err := m.CreateFormFile("file", "backup.zip")
	if err != nil {
		e.t.Fatal(err)
	}
	w.Write(backup)
	for k, v := range fields {
		m.WriteField(k, v)
	}
	m.Close()
	req := httptest.NewRequest(http.MethodPost, "/api/v1/platform/backup", &body)
	req.Header.Set("Content-Type", m.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+token)
	out := map[string]backupCount{}
	e.send(req, 200, &out)
	return out
}

func TestBackupRestoresWhatIsMissing(t *testing.T) {
	e := newEnv(t)
	admin := e.staffLogin("admin", "admin-password-123")
	wh, owner := e.warehouse(admin, "backup")
	e.do("POST", "/api/v1/admin/warehouses/"+wh.ID+"/items", owner, map[string]any{"name": "Lamp", "category": "furniture", "price": 12.5}, 201, nil)
	visitor := e.visitor("backup@example.com")
	// A photo proves bytes survive, and is larger than the ordinary upload limit.
	photo := append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte{0, 1, 2, 250}, 1<<20)...)
	ctx := context.Background()
	if _, err := e.pool.Exec(ctx, `INSERT INTO images (content_type, data) VALUES ('image/png', $1)`, photo); err != nil {
		t.Fatal(err)
	}

	req := httptest.NewRequest(http.MethodGet, "/api/v1/platform/backup", nil)
	req.Header.Set("Authorization", "Bearer "+admin)
	resp, err := e.app.Test(req, 30000)
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("export: %v %v", err, resp)
	}
	backup, _ := io.ReadAll(resp.Body)
	e.do("GET", "/api/v1/platform/backup", owner, nil, 403, nil)
	e.do("GET", "/api/v1/platform/backup", visitor, nil, 403, nil)

	if _, err := e.pool.Exec(ctx, `DELETE FROM warehouses; DELETE FROM images; DELETE FROM visitors`); err != nil {
		t.Fatal(err)
	}
	all := "settings,accounts,warehouses,photos,sales,items,questions,requests"
	count := func(table string) (n int) {
		if err := e.pool.QueryRow(ctx, `SELECT count(*) FROM `+table).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return
	}

	preview := e.importBackup(admin, backup, map[string]string{"dry": "1"})
	if preview["items"].Restored != 1 || count("inventory_items") != 0 {
		t.Fatalf("preview: %+v, items %d", preview, count("inventory_items"))
	}
	// Items alone have nowhere to go.
	if got := e.importBackup(admin, backup, map[string]string{"groups": "items"})["items"]; got.Restored != 0 || got.Skipped != 1 {
		t.Fatalf("items without their warehouse: %+v", got)
	}
	e.importBackup(admin, backup, map[string]string{"groups": all})
	if count("inventory_items") != 1 || count("warehouses") != 1 {
		t.Fatalf("not restored: items %d, warehouses %d", count("inventory_items"), count("warehouses"))
	}
	var stored []byte
	if err := e.pool.QueryRow(ctx, `SELECT data FROM images`).Scan(&stored); err != nil || !bytes.Equal(stored, photo) {
		t.Fatalf("photo differs: %v, %d bytes", err, len(stored))
	}
	// The restored owner and visitor still sign in with their passwords.
	if count("staff_accounts") != 2 || count("visitors") == 0 {
		t.Fatalf("accounts: %d staff", count("staff_accounts"))
	}
	e.do("POST", "/api/v1/auth/login", "", map[string]string{"email": "backup@example.com", "password": "visitor-pass"}, 200, nil)

	var link struct{ URL string }
	e.do("POST", "/api/v1/platform/backup/photos-link", owner, nil, 403, nil)
	e.do("POST", "/api/v1/platform/backup/photos-link", admin, nil, 200, &link)
	resp, err = e.app.Test(httptest.NewRequest(http.MethodGet, link.URL, nil), 30000)
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("photos: %v %v", err, resp)
	}
	raw, _ := io.ReadAll(resp.Body)
	z, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil || len(z.File) != 1 || z.File[0].UncompressedSize64 != uint64(len(photo)) {
		t.Fatalf("photos zip: %v", err)
	}
	e.do("GET", link.URL+"x", "", nil, 403, nil)

	// The photos zip alone brings a lost photo back under the same id.
	var id, back string
	if err := e.pool.QueryRow(ctx, `SELECT id::text FROM images`).Scan(&id); err != nil || z.File[0].Name != "other/"+id+".png" {
		t.Fatalf("name in zip: %s, %v", z.File[0].Name, err)
	}
	if _, err := e.pool.Exec(ctx, `DELETE FROM images`); err != nil {
		t.Fatal(err)
	}
	if got := e.importBackup(admin, raw, map[string]string{"dry": "1"})["photos"]; got.Restored != 1 || count("images") != 0 {
		t.Fatalf("photos preview: %+v", got)
	}
	e.importBackup(admin, raw, map[string]string{"groups": "photos"})
	if err := e.pool.QueryRow(ctx, `SELECT id::text, data FROM images`).Scan(&back, &stored); err != nil || back != id || !bytes.Equal(stored, photo) {
		t.Fatalf("photo from zip: %s, %v", back, err)
	}
	if got := e.importBackup(admin, raw, map[string]string{"groups": "photos"})["photos"]; got.Restored != 0 {
		t.Fatalf("added twice: %+v", got)
	}

	// Every table is in the backup, apart from the two left out on purpose.
	covered := map[string]bool{"schema_migrations": true, "notification_jobs": true}
	for _, table := range backupTables {
		covered[table.name] = true
	}
	rows, err := e.pool.Query(ctx, `SELECT table_name::text FROM information_schema.tables WHERE table_schema=current_schema()`)
	if err != nil {
		t.Fatal(err)
	}
	tables, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range tables {
		if !covered[name] {
			t.Errorf("table %s is not backed up", name)
		}
	}

	// An edit stays unless replacing is asked for.
	if _, err := e.pool.Exec(ctx, `UPDATE inventory_items SET name='Edited'`); err != nil {
		t.Fatal(err)
	}
	name := func() (s string) {
		if err := e.pool.QueryRow(ctx, `SELECT name FROM inventory_items`).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return
	}
	e.importBackup(admin, backup, map[string]string{"groups": all})
	if name() != "Edited" {
		t.Fatalf("overwritten without asking: %q", name())
	}
	e.importBackup(admin, backup, map[string]string{"groups": "items", "replace": "1"})
	if name() != "Lamp" {
		t.Fatalf("not replaced: %q", name())
	}
}
