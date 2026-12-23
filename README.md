# The Warehouse

A mobile-first website for second-hand warehouses that sell objects rescued from old buildings: furniture,
tableware, decorations and household items. It is not a shop: there is no cart, checkout or delivery.

- **Backend:** Go 1.23 + Fiber, PostgreSQL (pgx). `backend/`
- **Frontend:** React 18 + TypeScript + Vite, installable PWA with Web Push. `frontend/`
- **Hosting:** Render (PostgreSQL, Web Service, Static Site). See `deploy/render.md`.
- **API contract:** `docs/API.md`

## What it does

- **Several warehouses on one site.** The main admin (`ADMIN_USERNAME`) creates warehouses and their owner
  accounts. Each owner manages only their own warehouse. The main admin can manage every warehouse.
- **Visitors** register once with email and password and use that account for every warehouse:
  - RSVP to opening days and change their answer later.
  - Browse available and sold items, and open an item to see its photo gallery.
  - Ask a warehouse for an item, either a general request or one about a specific item.
  - See the owner's replies (message, photo, price) and get a push notification when a reply arrives.
- **Owners** manage their warehouse in `#/admin`:
  - Opening days (draft, published or cancelled) with the attendance list: names, emails and answers.
  - Inventory: multiple photos per item, edit, mark sold or available.
  - Announcements.
  - Requests: reply or close.
  - The warehouse profile.
- **Photos** are uploaded from the admin screens. The browser shrinks each photo to at most 1600 px before
  upload, and the API stores it in PostgreSQL. No external storage account is needed.

## Local development

```bash
docker compose up -d db                     # PostgreSQL on localhost:5432
cp .env.example .env && set -a && source .env && set +a
cd backend && go run ./cmd/api              # applies migrations, creates the main admin
cd frontend && npm install && VITE_API_URL=http://localhost:8080 npm run dev
```

Open http://localhost:5173. Staff sign in at `#/staff`.

### Tests

```bash
cd backend
go test ./...                                                    # unit tests
TEST_DATABASE_URL=postgres://warehouse:warehouse@localhost:5432/warehouse_test?sslmode=disable go test -p 1 ./...
```

The integration tests drop and recreate the `public` schema of `TEST_DATABASE_URL`, so give them their own
database. They cover these areas:

- Authentication and password hashing.
- Rejection of forged tokens.
- Owner, visitor and main-admin access rules.
- RSVP changes.
- Inventory status.
- Request privacy and replies.
- Push subscriptions and delivery to a mock push service.
- Image upload validation.
- CORS.

## Push notifications

Generate a VAPID key pair once (for example `npx web-push generate-vapid-keys`).

- **API:** set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (`mailto:` or an `https://` URL).
- **Frontend:** set only the public key, as `VITE_VAPID_PUBLIC_KEY`.

Notifications are queued in the database and delivered by a background worker in the API. Visitors get one
when an owner replies to their request. They also get one when a warehouse they have RSVP'd to or asked
something publishes a new opening. On iPhone, the site must first be added to the Home Screen.

## Known limitations

- There is no email verification or password-reset email; that would need an email provider.
  - The main admin can reset owner passwords.
  - Visitors change their own password while signed in.
- Photos are stored in PostgreSQL. This works for a few thousand photos; a larger catalogue should move them
  to object storage.
