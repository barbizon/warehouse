# Warehouse API (v1)

Base URL: `${VITE_API_URL}/api/v1`. JSON everywhere except image upload and image download.
Errors are always `{"error": "human readable message"}` with a 4xx/5xx status.
Auth: `Authorization: Bearer <token>` (JWT, 14 days). Times are RFC 3339 strings. Prices are JSON numbers (2 decimals) or `null`.

## Roles

- `visitor` — registers with email + password. One account works for every warehouse.
- `owner` — staff account bound to one warehouse (`warehouse_id`). Manages that warehouse only.
- `superadmin` — the platform's main admin (bootstrapped from `ADMIN_USERNAME`/`ADMIN_PASSWORD`).
  Creates warehouses and owner accounts, and can manage every warehouse like an owner.

## Shapes

```ts
type User = { id: string; name: string; role: 'visitor'|'owner'|'superadmin';
  email?: string;                  // visitors
  warehouse_id?: string|null;      // owners
  warehouse_slug?: string|null;    // owners
  avatar_url: string }             // profile photo, '' when none
type Warehouse = { id: string; slug: string; name: string; tagline: string; description: string;
  address: string; active: boolean }
type Event = { id: string; warehouse_id: string; warehouse_slug: string; warehouse_name: string;
  title: string; description: string; image_url: string; photo_urls: string[];
  address: string; lat: number|null; lng: number|null;   // sale place; lat and lng are set together or not at all
  starts_at: string; ends_at: string|null;
  status: 'draft'|'published'|'cancelled'; questions_allowed: boolean; coming_count: number; not_coming_count: number;
  my_status: 'coming'|'not_coming'|null }   // my_status only filled for a signed-in visitor
type Item = { id: string; warehouse_id: string; warehouse_slug: string; warehouse_name: string;
  name: string; description: string; category: string; price: number|null; currency: string;
  status: 'available'|'sold'; photo_urls: string[]; created_at: string; sold_at: string|null;
  questions_allowed: boolean }   // false: visitors cannot ask about it
type Announcement = { id: string; warehouse_id: string; title: string; body: string; image_url: string;
  published_at: string }
type Reply = { message: string; price: number|null; currency: string; photo_url: string; updated_at: string }
type VisitorRequest = { id: string; warehouse_slug: string; warehouse_name: string;
  item: { id: string; name: string } | null; sale: { id: string; name: string } | null; description: string;
  status: 'pending'|'answered'|'closed'; created_at: string; reply: Reply|null }
type AdminRequest = VisitorRequest & { visitor_name: string; visitor_email: string }
type Attendee = { visitor_name: string; visitor_email: string; status: 'coming'|'not_coming'; updated_at: string }
type StaffAccount = { id: string; email: string; name: string; role: 'owner'|'superadmin';
  warehouse_id: string|null; warehouse_name: string|null; created_at: string }
```

Image URLs (`image_url`, `photo_urls[]`, `photo_url`) are either absolute `https://…` URLs or
relative paths like `/api/v1/images/<uuid>`. The frontend must prefix relative ones with `VITE_API_URL`.

## Public (no auth; a visitor token is optional and fills `my_status`)

| Method | Path | Result |
|---|---|---|
| GET | `/warehouses` | `Warehouse[]` (active only) |
| GET | `/warehouses/:slug` | `Warehouse` |
| GET | `/events/upcoming` | `Event[]` upcoming published events across all warehouses, soonest first |
| GET | `/events/:id` | — | One published garage sale, with all its photos (`photo_urls`). |
| GET | `/warehouses/:slug/events` | `Event[]` upcoming published events of one warehouse |
| GET | `/warehouses/:slug/items?status=available\|sold\|all&category=X` | `Item[]` (default `available`), newest first |
| GET | `/warehouses/:slug/categories` | `string[]` categories that have items |
| GET | `/items/:id` | `Item` |
| GET | `/warehouses/:slug/announcements` | `Announcement[]` newest first |
| GET | `/items?limit=N&offset=M` | `Item[]` available items of active warehouses, newest first; `limit` 1–200 |
| GET | `/search?q=X` | `{items: Item[], events: Event[]}`; `q` 2–100 characters, every word must match; at most 40 items and 10 upcoming sales |
| GET | `/images/:id` | image bytes (immutable cache) |

"Upcoming" = `starts_at` (or `ends_at` when set) is later than now minus 12 hours.

## Auth

| Method | Path | Body | Result |
|---|---|---|---|
| POST | `/auth/register` | `{email, name, password}` (password ≥ 8) | 201 `{token, user}` |
| POST | `/auth/login` | `{email, password}` (visitors, owners and the main admin alike) | `{token, user}` (visitors) |
| GET | `/auth/me` | — | `User` |
| PUT | `/auth/password` | `{current_password, new_password}` | 204 (any role) |
| PUT | `/me/avatar` | multipart, field `file` (an image) | `{avatar_url}` (any role) |
| DELETE | `/me/avatar` | — | 204 (any role) |

## Visitor (role `visitor`)

| Method | Path | Body | Result |
|---|---|---|---|
| PUT | `/events/:id/rsvp` | `{status: 'coming'\|'not_coming'}` | `Event` (updated counts + `my_status`) |
| DELETE | `/events/:id/rsvp` | — | Withdraws the visitor's answer. |
| POST | `/requests` | `{item_id?: string, event_id?: string, description}` (≤ 3000 chars). Without either the request is general (no warehouse); with one, it belongs to that item's or sale's warehouse; 403 when the owner turned questions off there | 201 `VisitorRequest`; queues a push to the owners concerned |
| GET | `/me/requests` | — | `VisitorRequest[]` newest first, with every warehouse's reply in `replies` |
| POST | `/push/subscriptions` (visitors and staff) | `{endpoint, keys: {p256dh, auth}, lang: 'en'\|'he'}` (`PushSubscription.toJSON()` plus the site language; re-post to change the language) | 204 |
| DELETE | `/push/subscriptions` | `{endpoint}` | 204 |
| POST | `/push/test` | — | 202, queues a test notification to the caller's devices |

## Staff (role `owner` for its own `:wid`, or `superadmin` for any)

`:wid` is the warehouse id.

| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/admin/warehouses/:wid` | — | `Warehouse & {stats: {upcoming_events, available_items, sold_items, pending_requests}}` |
| PUT | `/admin/warehouses/:wid` | `{name, tagline, description, address}` | `Warehouse` |
| GET | `/admin/warehouses/:wid/events` | — | `Event[]` all statuses, newest `starts_at` first |
| POST | `/admin/warehouses/:wid/events` | `{title, description, photo_urls, address?, lat?, lng?, starts_at, ends_at?, status}` | 201 `Event` |
| PUT | `/admin/warehouses/:wid/events/:id` | same as POST | `Event` |
| DELETE | `/admin/warehouses/:wid/events/:id` | — | 204 |
| GET | `/admin/warehouses/:wid/events/:id/attendance` | — | `Attendee[]` |
| GET | `/admin/warehouses/:wid/items?status=available\|sold\|all` | — | `Item[]` (default `all`) |
| POST | `/admin/warehouses/:wid/items` | `{name, description, category, price, currency?, status?, photo_urls}` | 201 `Item` |
| PUT | `/admin/warehouses/:wid/items/:id` | same as POST | `Item` |
| PATCH | `/admin/warehouses/:wid/items/:id/status` | `{status: 'available'\|'sold'}` | `Item` |
| DELETE | `/admin/warehouses/:wid/items/:id` | — | 204 |
| GET | `/admin/warehouses/:wid/announcements` | — | `Announcement[]` |
| POST | `/admin/warehouses/:wid/announcements` | `{title, body, image_url}` | 201 `Announcement` |
| PUT | `/admin/warehouses/:wid/announcements/:id` | same | `Announcement` |
| DELETE | `/admin/warehouses/:wid/announcements/:id` | — | 204 |
| GET | `/admin/requests` | — | `AdminRequest[]`: general requests plus questions about the owner's items (all for the main admin), pending first. Owners see only their own reply in `replies` and no visitor email |
| GET | `/admin/requests/unseen` | — | `{count}` requests that arrived since the caller last opened the list |
| POST | `/admin/requests/seen` | — | 204, marks the list as seen |
| PUT | `/admin/requests/:id/reply` | `{message, price, currency?, photo_url}` (owners only; one reply per warehouse, re-sending edits it) | `AdminRequest`; queues a push to the visitor |
| PATCH | `/admin/requests/:id/status` | `{status: 'closed'\|'pending'\|'answered'}` (main admin: any request; owner: questions about own items) | `AdminRequest` |
| POST | `/admin/images` | `multipart/form-data` field `file` (JPEG/PNG/WebP/GIF, ≤ 5 MB) | 201 `{url}` (relative) |

## Platform (role `superadmin`)

| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/platform/warehouses` | — | `Warehouse[]` including inactive |
| POST | `/platform/warehouses` | `{slug, name, tagline, description, address}` | 201 `Warehouse` |
| PATCH | `/platform/warehouses/:id/active` | `{active: boolean}` | `Warehouse` |
| PATCH | `/platform/warehouses/:id/notify` | `{notify_requests: boolean}` — owners of these warehouses get a push for every new general request | `Warehouse` |
| GET | `/platform/staff` | — | `StaffAccount[]` |
| POST | `/platform/staff` | `{email, name, password, warehouse_id}` (creates an owner) | 201 `StaffAccount` |
| PUT | `/platform/staff/:id/password` | `{password}` | 204 |
| DELETE | `/platform/staff/:id` | — | 204 (owners only) |

## Business switch, plans and requests

With Business off (the default) an owner asks for more quota; with it on, for a plan upgrade or a custom plan.

```ts
type PlanPeriod = { months: 1|3|6|12; price: number }   // price is the total for the period
type PlanDef = { key: 'free'|'basic'|'pro'; price: number; max_active_items: number; max_active_sales: number;
  items_per_month: number; sales_per_month: number; photos_per_post: number; max_warehouses: number;
  hours: boolean; notify: boolean; standing: boolean; periods: PlanPeriod[] }
type PlanRequest = { id: string; warehouse_id: string; warehouse_name: string; warehouse_slug: string;
  kind: 'quota'|'plan'|'custom'; plan: string|null; months: number|null; price: number|null;
  limit_key: ''|'max_active_items'|'max_active_sales'|'items_per_month'|'sales_per_month'|'photos_per_post'|'max_warehouses';
  note: string; status: 'pending'|'approved'|'declined'; created_at: string; decided_at: string|null }
```

| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/admin/warehouses/:wid/usage` | — | Limits and usage, plus `business`, `plan_months`, `plan_until`, `request` (latest `PlanRequest` while pending or declined, else `null`) and `offers` (`PlanDef[]` above the current plan; `[]` with Business off). `GET /platform/warehouses/:id/limits` returns the same |
| POST | `/admin/warehouses/:wid/plan-request` | `{kind, plan?, months?, limit_key?, note?}` (owner only; `quota` with Business off, `plan`/`custom` with it on; note ≤ 1000) | 201 `PlanRequest`; one waiting per warehouse (409); queues a push to the main admin |
| GET | `/platform/business` | — | `{business}` |
| PUT | `/platform/business` | `{business: boolean}` | `{business}` |
| GET | `/platform/plan-defs` | — | `PlanDef[]` |
| PUT | `/platform/plan-defs/:key` | `PlanDef` (at least one period; `price` is set from the shortest one) | `PlanDef` |
| GET | `/platform/plan-requests` | — | pending `PlanRequest[]`, oldest first |
| GET/PUT | `/platform/user_items` | `{user_items: bool}` | `{user_items}`; on: users without a warehouse may post items |
| GET | `/platform/pending-items` | – | users' items waiting for approval |
| POST | `/platform/pending-items/:id/approve` | – | 204 |
| POST | `/platform/pending-items/:id/decline` | `{reason?, send_reason?}` | 204; also takes a live user item down |
| GET | `/me/items` | – | `{open, max_photos, items, questions}` (users without a warehouse) |
| POST/PUT/PATCH/DELETE | `/me/items[/:id[/status]]` | as the owner item routes | the item; new and renamed items are `pending` |
| PUT | `/me/items/questions/:id/reply` | as the owner reply | the question |
| POST | `/images` | multipart `file` | `{url}` (any signed-in account that may post) |
| POST | `/platform/plan-requests/:id/approve` | — | 204 (`plan` requests only): moves the warehouse to the plan and period; queues a push to the owner |
| POST | `/platform/plan-requests/:id/decline` | `{reason?, send_reason?}` | 204; queues a push to the owner, with the reason if `send_reason` |

Declining a store application takes the same body. `?decided=1` on `/platform/plan-requests` and `/platform/store-applications` lists the answered ones, newest first (`decline_reason`, `reason_sent`).

`PUT /platform/warehouses/:id/limits` marks a waiting `quota` or `custom` request approved. `PATCH /platform/warehouses/:id/plan` clears `plan_months` and `plan_until`.

## Backup (role `superadmin`)

- `GET /platform/backup` — a zip with one `<table>.jsonl` per table (all but `notification_jobs` and `schema_migrations`). Holds password hashes. `?photos=0` leaves the photos out.
- `POST /platform/backup` — multipart `file`, `groups` (comma separated: `accounts,warehouses,sales,items,photos,questions,requests,settings`),
  a photos zip is accepted too (files named `<id>.<ext>`, in any folder); `replace=1` to overwrite rows that exist, `dry=1` to preview. Nothing is deleted. Answers `{group: {total, restored, skipped}}`. Up to 200 MB.
- `POST /platform/backup/photos-link` — `{url, count}`; `url` downloads every photo as a zip without signing in, for one minute.

## Tasks (`/admin/warehouses/:wid/tasks`)

Open to `superadmin`; to an owner only when `allow_tasks` is on (`PATCH /platform/warehouses/:id/tasks` `{allow_tasks}`).

- `GET ""` plans with progress; `POST ""` `{name, target_date, event_id, steps: [title]}`.
- `GET|PUT|DELETE /:plan`; `POST /:plan/steps`; `PUT /:plan/order` `{ids}` (step ids in their new order; times are redistributed in date order down the list); `PUT|DELETE /:plan/steps/:step` `{title, details, starts_at, ends_at, status}` (`todo|doing|paused|done`).
- `POST /:plan/steps/:step/notes` `{note, at}` (`at` optional, default now); `PUT .../notes/:id`. A status change is added to the history by itself.

## Push payload (what the service worker receives)

`{"title": string, "body": string, "url": string}` — `url` is a frontend hash route such as `/#/requests`.
Title and body are in the language the device subscribed with (English or Hebrew).

Openings (garage sales) take `photo_urls` (up to 12) like items; the first photo is also returned as `image_url`.

## Trial period

A warehouse on the free plan is on trial. After its last day visitors no longer see its items and sales, or send it messages, and its owner cannot post, until the main admin moves the date or unblocks it.

`GET /platform/trials`, `PUT /platform/warehouses/:id/trial` `{ends, unblocked}`, `GET|PUT /platform/trial` `{days}`.
