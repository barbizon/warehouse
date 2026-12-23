# Render deployment

| Resource | Type | Settings |
|---|---|---|
| `warehouse-db` | PostgreSQL | same region as the API |
| `warehouse-api` | Web Service (Go) | root `backend`, build `mkdir -p bin && go build -o bin/api ./cmd/api`, start `./bin/api`, health check `/health` |
| `warehouse-frontend` | Static Site | root `frontend`, build `npm install && npm run build`, publish `dist` |

## API environment

| Key | Value |
|---|---|
| `APP_ENV` | `production` |
| `DATABASE_URL` | Internal Database URL. To share a database with another app, append `?search_path=warehouse` (or `&search_path=warehouse`): the API then creates and uses its own `warehouse` schema. |
| `SESSION_SECRET` | random, 32+ characters |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | the main admin; created on first start only (password 12+ characters) |
| `CORS_ORIGINS` | exact frontend URL, e.g. `https://warehouse-frontend.onrender.com` (comma-separate several) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Web Push keys |
| `VAPID_SUBJECT` | `mailto:` address or `https://` URL |

Render sets `PORT`. The schema migrations in `backend/internal/db/migrations` run at startup.
In production the API refuses to start with a weak or missing secret, admin password or a `*` CORS origin.

## Frontend build environment

| Key | Value |
|---|---|
| `VITE_API_URL` | API public URL, no trailing slash |
| `VITE_VAPID_PUBLIC_KEY` | the public VAPID key only |

The site uses hash routes (`/#/...`), so no rewrite rules are needed.

## Notes

- A free Render PostgreSQL database expires 30 days after creation. Upgrade it to a paid plan to keep the data.
- A free web service sleeps after 15 idle minutes; the first request after that takes about a minute.
- Changing `ADMIN_PASSWORD` later does not change an existing admin's password; change it in the app (`#/account`).
