/**
 * Entity types shaped like order-service responses (snake_case, see PROJECT_MAP_order-service.md
 * and services/order-service/src/schemas). Display-only joins (customer_name, …) are marked.
 */

export type Role = 'admin' | 'manager' | 'prepress' | 'postpress'

export interface RoleResponse {
  id: string
  role: Role
}

export interface User {
  id: string
  email: string
  name: string
  middlename: string | null
  lastname: string | null
  phone1: string | null
  phone2: string | null
  telegram: string | null
  company_id: string
  role_id: string
  team_id: string | null
  role: RoleResponse
}

export interface Company {
  id: string
  name: string
  edrpou_code: string
  itn_code: string | null
  email: string | null
  phone1: string | null
  address1: string | null
}

export type OrderStatus =
  | 'pending'
  | 'paid'
  | 'execution'
  | 'printing'
  | 'printed'
  | 'postprint'
  | 'done'
  | 'waiting_delivery'
  | 'shipped'
  | 'successful'
  | 'canceled'
  | 'returned'

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded'

/** W = created on the website, O = offline (manager) */
export type OrderSource = 'W' | 'O'

export type SalesChannel = 'site' | 'telegram' | 'viber' | 'email' | 'offline'

export interface Order {
  id: string
  order_number_id: number
  source: OrderSource
  customer_id: string
  company_id: string
  seller_id: string
  status: OrderStatus
  total_price: string
  currency: string
  cart_id: string
  super_order_id: string | null
  payment_id: string | null
  delivery_id: string | null
  manager_id: string | null
  finish_at: string | null
  done_at: string | null
  created_at: string
  // display joins (mock-only until the journal endpoint exists)
  customer_name: string
  channel: SalesChannel
  summary: string
}

// ---- Auth ----
export interface TokenResponse {
  access_token: string
  token_type: 'bearer'
}

export interface SmsVerifyResponse extends TokenResponse {
  is_new_user: boolean
}

// ---- Dashboard / analytics ----
export type WidgetId =
  | 'finance'
  | 'revenue'
  | 'top'
  | 'channels'
  | 'schedule'
  | 'schedule_week'
  | 'attention'
  | 'orders'

export type WidgetWidth = 1 | 2 | 3

export interface DashboardWidget {
  id: WidgetId
  w: WidgetWidth
  order: number
  hidden: boolean
  settings: Record<string, unknown>
}

export interface DashboardLayout {
  widgets: DashboardWidget[]
}

export interface FinanceTotals {
  revenue: number
  orders: number
  avg_check: number
  quote_requests: number
}

export interface FinanceResponse {
  total: FinanceTotals
  by_company: Array<FinanceTotals & { company_id: string; name: string }>
  prev: FinanceTotals
}

export interface RevenuePoint {
  date: string
  revenue: number
  orders: number
}

export interface RevenuePlan {
  month: string
  amount: number
  distribution: 'even' | 'workdays'
}

export interface TopCategory {
  id: string
  name: string
  revenue: number
  qty: number
}

export interface TopProduct {
  id: string
  name: string
  revenue: number
  qty: number
}

export interface ChannelStat {
  channel: Exclude<SalesChannel, 'offline'>
  orders: number
  revenue: number
}

export interface Workday {
  start: string
  end: string
  lunch_start: string
  lunch_minutes: number
  step: number
}

export interface ScheduleJob {
  order_number: string
  operation: string
  /** ISO local datetime, e.g. 2026-11-25T10:00 */
  start: string
  duration: number
}

export interface ScheduleResponse {
  workday: Workday
  jobs: ScheduleJob[]
}

export type AttentionReasonKind = 'overdue' | 'preflight' | 'unpaid'

export interface AttentionItem {
  order_id: string
  order_number: string
  customer_name: string
  status: OrderStatus
  reason_kind: AttentionReasonKind
  severity: 'error' | 'warning'
  reason: string
}

export interface ReadyOrder {
  order_id: string
  order_number: string
  customer_name: string
  summary: string
}

export interface NavCounters {
  notifications: number
  orders: number
  preflight: number
}
