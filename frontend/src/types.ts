export type Role = 'visitor' | 'owner' | 'superadmin'

export type User = {
  id: string
  name: string
  role: Role
  email?: string
  warehouse_id?: string | null
  warehouse_slug?: string | null
  warehouse_active?: boolean
  avatar_url?: string
  /** Owners: every warehouse they run (warehouse_id is the one they work on now) and how many they may run. */
  warehouses?: { id: string; slug: string; name: string; active: boolean; logo_url: string }[]
  max_warehouses?: number
}

export type Warehouse = {
  id: string
  slug: string
  name: string
  tagline: string
  description: string
  address: string
  active: boolean
  notify_requests: boolean
  trusted: boolean
  rating_avg: number
  rating_count: number
  logo_url: string
  show_sold_prices?: boolean
  allow_tasks?: boolean
}

export type MonthSales = { month: string; count: number; total: number }

export type WarehouseStats = {
  upcoming_events: number
  available_items: number
  sold_items: number
  pending_requests: number
}

export type EventStatus = 'draft' | 'published' | 'cancelled'
export type RsvpStatus = 'coming' | 'not_coming'

export type WarehouseEvent = {
  id: string
  warehouse_id: string
  warehouse_slug: string
  warehouse_name: string
  title: string
  description: string
  image_url: string
  photo_urls: string[]
  address: string
  lat: number | null
  lng: number | null
  starts_at: string | null
  ends_at: string | null
  status: EventStatus
  coming_count: number
  not_coming_count: number
  my_status: RsvpStatus | null
  questions_allowed: boolean
  notice: boolean
  warehouse_trusted: boolean
  warehouse_rating_avg: number
  warehouse_rating_count: number
}

export type ItemStatus = 'available' | 'sold'

export type Item = {
  approval: 'pending' | 'approved' | 'declined'
  decline_reason?: string
  user_item: boolean
  id: string
  warehouse_id: string
  warehouse_slug: string
  warehouse_name: string
  name: string
  description: string
  category: string
  price: number | null
  currency: string
  status: ItemStatus
  photo_urls: string[]
  created_at: string
  sold_at: string | null
  questions_allowed: boolean
  fav_count: number
  warehouse_trusted: boolean
  warehouse_rating_avg: number
  warehouse_rating_count: number
  site_discount: number
  discount_uses: number
  show_sold_price: boolean
}

export type Reply = {
  warehouse_slug: string
  warehouse_name: string
  message: string
  price: number | null
  currency: string
  photo_url: string
  updated_at: string
}

export type RequestStatus = 'pending' | 'answered' | 'closed'

export type VisitorRequest = {
  id: string
  warehouse_slug: string
  warehouse_name: string
  item: { id: string; name: string } | null
  sale: { id: string; name: string } | null
  description: string
  status: RequestStatus
  created_at: string
  /** Every warehouse's answer for the visitor and the main admin; only their own answer for an owner. */
  replies: Reply[]
}

export type AdminRequest = VisitorRequest & { visitor_name: string; visitor_email: string }

export type Attendee = {
  visitor_name: string
  visitor_email: string
  status: RsvpStatus
  updated_at: string
}

export type StaffAccount = {
  id: string
  email: string
  name: string
  role: 'owner' | 'superadmin'
  warehouse_id: string | null
  warehouses: { id: string; name: string }[]
  max_warehouses: number
  created_at: string
  locked: boolean
}

export type VisitorAccount = { id: string; email: string; name: string; created_at: string; locked: boolean }

export type AuthResult = { token: string; user: User }

export type StoreApplication = {
  id: string
  store_name: string
  note: string
  status: 'pending' | 'approved' | 'declined'
  created_at: string
  decided_at: string | null
  visitor_name: string
  visitor_email: string
  decline_reason: string
  reason_sent: boolean
}

export type Limits = { max_active_items: number; max_active_sales: number; items_per_month: number; sales_per_month: number; photos_per_post: number; max_warehouses: number }
export type LimitOverrides = { [K in keyof Limits]: number | null }
export type LimitKey = keyof Limits | 'sales' | 'items' | 'trial'

// A free-plan warehouse's trial: its last day, and whether its content is hidden now.
export type Trial = { warehouse_id: string; ends: string; unblocked: boolean; blocked: boolean }
export type PlanPeriod = { months: 1 | 3 | 6 | 12; price: number }
export type PlanDef = Limits & {
  key: 'free' | 'basic' | 'pro'
  price: number
  hours: boolean
  notify: boolean
  standing: boolean
  sales: boolean
  items: boolean
  /** Periods on offer, shortest first; each price is a month. */
  periods: PlanPeriod[]
}
export type PlanRequest = {
  id: string
  warehouse_id: string
  warehouse_name: string
  warehouse_slug: string
  kind: 'quota' | 'plan' | 'custom'
  plan: PlanDef['key'] | null
  months: PlanPeriod['months'] | null
  price: number | null
  limit_key: LimitKey | ''
  note: string
  status: 'pending' | 'approved' | 'declined'
  created_at: string
  decided_at: string | null
  decline_reason: string
  reason_sent: boolean
}
export type WarehouseLimits = {
  trial_ends: string | null
  blocked: boolean
  allow_sales: boolean
  allow_items: boolean
  business: boolean
  plan_months: number | null
  plan_until: string | null
  request: PlanRequest | null
  offers: PlanDef[]
  trusted: boolean
  allow_hours: boolean
  allow_notify: boolean
  allow_standing: boolean
  plan: string | null
  price: number | null
  defaults: Limits
  overrides: LimitOverrides
  limits: Limits
  used: { active_items: number; active_sales: number; items_month: number; sales_month: number; warehouses: number }
}
export type Rating = { rating_avg: number; rating_count: number; mine: number | null }

export type PromotionKind = 'warehouse' | 'sale' | 'item'
export type Promotion = {
  id: string
  kind: PromotionKind
  target_id: string
  target_name: string
  warehouse_name: string
  starts_at: string
  ends_at: string
}

export type Collection = { id: string; slug: string; name: string; name_en: string; tagline: string; color: string; active: boolean }
