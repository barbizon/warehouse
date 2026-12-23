# The Warehouse

A mobile-first second-hand warehouse website with a Go/Fiber API, PostgreSQL, and React/TypeScript frontend. This repository contains an initial deployable MVP implementation.

## Features in this version

- Public landing page with opening dates, available inventory, and announcements.
- Owner login, created on first API startup from `ADMIN_USERNAME` and `ADMIN_PASSWORD`.
- Visitor registration and login using email + password.
- Visitors can RSVP to an opening and change their status.
- Owner can create/delete opening events and see attendee names, email addresses and statuses.
- Owner can add inventory, mark available items sold, and delete items.
- Owner can publish announcements.
- Visitors can submit an item request; owner can send one response containing text, optional price and an image URL.
- Visitor can view their requests and replies after signing in.
- Web Push subscription and queued push delivery for new published openings and owner replies, when VAPID keys are configured.
- Public image URLs can be attached to events, inventory items, announcements and request replies.

## Important MVP boundaries / known limitations

- Images are referenced by public HTTPS URLs. There is no built-in file uploader or multi-image gallery yet. Upload images to an image host (for example Cloudinary or another S3-compatible service) and paste the public URL into the admin form.
- One image URL per event, item, announcement or request response in this version.
- Visitor email verification and password-reset emails are not implemented. Visitor accounts are password-based.
- Push delivery requires VAPID keys and a browser that supports Web Push. Push is opt-in. On iPhone/iPad, users generally need to add the site to the Home Screen before enabling web notifications.
- This MVP does not include payments, cart, checkout, delivery, item reservations, live chat, or social features.
- Run a real build and end-to-end test after dependencies are installed; this environment could not download Go/npm dependencies, so compilation could not be verified here.

## Requirements

- Go 1.23+
- Node.js 20+
- PostgreSQL 15+

## Local setup

1. Start PostgreSQL:

   ```bash
   docker compose up -d db
   ```

2. In a terminal, set environment variables. Copy `.env.example` to `.env`, then export them (or set the same values in your shell). The Go API does not automatically load `.env` files.

   ```bash
   cp .env.example .env
   set -a && source .env && set +a
   ```

3. Start the API. It applies the SQL schema on startup and creates the admin account if it does not exist.

   ```bash
   cd backend
   go mod tidy
   go run ./cmd/api
   ```

4. In another terminal, install and start the frontend:

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

5. Open `http://localhost:5173`. Admin login uses `ADMIN_USERNAME` and `ADMIN_PASSWORD`. Visitors can create an account from the Sign in panel.

## Web Push keys

Generate a VAPID key pair once, for example:

```bash
npx web-push generate-vapid-keys
```

Set the private and public keys on the API as `VAPID_PRIVATE_KEY` and `VAPID_PUBLIC_KEY`. Set the public key as the frontend build variable `VITE_VAPID_PUBLIC_KEY`. Never expose the private key in the frontend. `VAPID_SUBJECT` should be a contact URI such as `mailto:you@example.com`.

## Render deployment

Follow `deploy/render.md`. Use a Render PostgreSQL database, a Go Web Service for the API, and a Static Site for the frontend. Configure the frontend's `VITE_API_URL` to the API's public URL and the API's `CORS_ORIGINS` to the frontend's exact public URL.
