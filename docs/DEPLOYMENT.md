# Deployment record

Live since 2026-12-23.

| What | Where |
|---|---|
| Website | https://warehouse-frontend-r05z.onrender.com |
| API | https://warehouse-api-ez9z.onrender.com (`/health`) |
| Repository | https://github.com/barbizon/warehouse (`main`) |

## Render resources (Frankfurt)

| Name | Type | Plan | Settings |
|---|---|---|---|
| `warehouse-api` | Web Service (Go) | Free | root `backend`, build `mkdir -p bin && go build -o bin/api ./cmd/api`, start `./bin/api`, health `/health`, auto-deploy on commit |
| `warehouse-frontend` | Static Site | Free | root `frontend`, build `npm install && npm run build`, publish `dist`, auto-deploy on commit |
| `outsydb` (existing) | PostgreSQL | Free | shared with the Outsy project; the warehouse uses its own `warehouse` schema (`DATABASE_URL` ends with `?search_path=warehouse`) |

Render pulls the code from the public repository URL. Render's GitHub link belongs to another GitHub account,
which cannot see this repository.

## Environment

- **API:** `APP_ENV`, `DATABASE_URL`, `SESSION_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `CORS_ORIGINS`
  (the website URL), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (the website URL).
- **Website:** `VITE_API_URL`, `VITE_VAPID_PUBLIC_KEY`.
- **Secret values:** kept only in Render and in the owner's private local credentials file, never in Git.

## Limitations

- `outsydb` is a free database. **Render deletes it on 2027-01-03 unless it is upgraded**, and that would remove
  both Outsy's and the warehouse's data. Render allows only one free database per workspace.
- Free web services sleep after 15 idle minutes; the first request afterwards takes about 50 seconds.
- All free web services in the workspace share 750 instance hours per month.
- Photos are stored in PostgreSQL. The free database is limited to 1 GB in total, shared with Outsy.
- There is no email verification or password-reset email.
