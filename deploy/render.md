# Deploy The Warehouse to Render

Deploy three Render resources: PostgreSQL, a Go Web Service (API), and a Static Site (frontend). Use a paid PostgreSQL plan for production data; free instances may have limits or expire according to Render's current plan terms.

## 1. Create PostgreSQL

1. In the Render Dashboard choose **New → PostgreSQL**.
2. Name it `warehouse-db` and choose a region close to your visitors and API.
3. Create the database.
4. Open the database page and copy its **Internal Database URL**. Use this as `DATABASE_URL` on the API service. Do not put it in frontend environment variables.

## 2. Create the API Web Service

1. Choose **New → Web Service** and connect the GitHub repository containing this project.
2. Select the repository root (not a subdirectory) if Render asks for the repository; set **Root Directory** to `backend`.
3. Runtime: **Go**.
4. Build Command:

   ```bash
   mkdir -p bin && go build -o bin/api ./cmd/api
   ```

5. Start Command:

   ```bash
   ./bin/api
   ```

6. Add these environment variables:

   | Key | Value |
   |---|---|
   | `APP_ENV` | `production` |
   | `DATABASE_URL` | Internal Database URL from step 1 (use Render's database connection reference if available) |
   | `SESSION_SECRET` | A unique random secret, at least 32 characters |
   | `ADMIN_USERNAME` | Your chosen admin username |
   | `ADMIN_PASSWORD` | A strong, unique admin password |
   | `CORS_ORIGINS` | Exact frontend URL, e.g. `https://warehouse-web.onrender.com` |
   | `VAPID_PUBLIC_KEY` | VAPID public key (optional until push is configured) |
   | `VAPID_PRIVATE_KEY` | VAPID private key (optional until push is configured) |
   | `VAPID_SUBJECT` | `mailto:you@example.com` |

   Render provides `PORT`; the API listens on it automatically. The database schema is applied automatically at API startup.

7. Create the service and wait for the first deploy. Copy its public URL, e.g. `https://warehouse-api.onrender.com`.

**Admin bootstrap:** on the first successful API start, the service inserts the admin user if `ADMIN_USERNAME` does not already exist. Changing the environment password later does not reset an existing admin password. Keep the original password safe.

## 3. Create the frontend Static Site

1. Choose **New → Static Site** and connect the same repository.
2. Set **Root Directory** to `frontend`.
3. Build Command:

   ```bash
   npm install && npm run build
   ```

4. Publish Directory: `dist`.
5. Add build environment variables:

   | Key | Value |
   |---|---|
   | `VITE_API_URL` | API public URL from step 2, e.g. `https://warehouse-api.onrender.com` (no trailing slash) |
   | `VITE_VAPID_PUBLIC_KEY` | Same VAPID public key used by the API; optional until push is configured |

6. Create the Static Site and wait for deployment. Copy its public URL.

## 4. Connect CORS

Go back to the API Web Service → Environment and set `CORS_ORIGINS` to the exact Static Site URL (scheme included, no trailing slash), for example `https://warehouse-web.onrender.com`. Save changes and redeploy the API.

If you later add a custom domain, update `CORS_ORIGINS` to that exact domain and redeploy.

## 5. Verify

- Open the Static Site URL. The public site should load.
- Open `https://YOUR-API-URL/health`; it should return `{"status":"ok","service":"warehouse-api"}`.
- Sign in through the site using the admin username/password configured in step 2.
- Create a test opening event, inventory item and announcement.
- Register a visitor account in a private/incognito window and test RSVP, changing RSVP, request submission and request reply.
- For push, configure both VAPID keys on the API and public key on the frontend, redeploy both services, then sign in as a visitor and select **Enable push notifications**.

## 6. Image hosting

This version stores public image URLs, not uploaded image files. Upload each photo to an HTTPS image host and paste its public URL into the relevant form. Do not store uploads on the API container filesystem: Render service filesystems are ephemeral unless a persistent disk is configured, and a persistent disk is not shared with the Static Site.

## 7. Operations and safety

- Keep `DATABASE_URL`, `SESSION_SECRET`, `ADMIN_PASSWORD` and `VAPID_PRIVATE_KEY` private.
- Never add secrets to Git or frontend `VITE_*` variables (the VAPID public key is safe to expose; the private key is not).
- Set up regular PostgreSQL backups and test restoring one.
- Use HTTPS only for the public site; browsers require a secure context for Web Push.
- This MVP does not yet provide email verification, password reset, image uploads, multiple images per listing, or a full audit log. Consider these before using it for a large public audience.
