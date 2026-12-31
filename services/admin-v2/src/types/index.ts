import type { Posting, ReturnedLine } from '@/features/money/types'
import type { MergedRule } from '@/features/merged/types'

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
  /** the highest of the rights of the person */
  role: RoleResponse
  /** «Права доступу» of the person, the highest first; a person may work in several places */
  roles?: Role[]
  /** «Права доступу» of these roles together, only what differs from the defaults */
  rights?: Record<string, boolean>
}

export type OrderStatus =
  | 'calculation'
  | 'remind'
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

export type PaymentMethod = 'cash' | 'card' | 'liqpay' | 'monopay' | 'bank'
export type DeliveryType = 'np' | 'pickup' | 'taxi'

export interface OrderDelivery {
  type: DeliveryType
  /** НП: ТТН (null → «ТТН не створено») */
  ttn: string | null
  city: string | null
  /** НП: «відд. №12» / «адресна»; самовивіз: філія; таксі: адреса */
  point: string | null
  /** the ТТН was made in the cabinet of Nova Poshta, only its number is typed in */
  manual?: boolean
}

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
  /** the branch that accepts and hands over the order */
  branch_id: string
  /** the branch that makes it: its people, machines and stock */
  production_branch_id: string
  /** Deadline (order-service finish_at) */
  finish_at: string | null
  done_at: string | null
  /** when it became «Готово»: the date of the waybill */
  ready_at?: string
  created_at: string
  // ---- joins / prototype fields (mock-only until the journal endpoint exists) ----
  /** "W-2481" */
  number: string
  customer_name: string
  contact_name: string
  channel: SalesChannel
  summary: string
  payment_status: PaymentStatus
  payment_method: PaymentMethod | null
  delivery: OrderDelivery
  /** finish_at carries a meaningful time (otherwise date only) */
  deadline_has_time: boolean
  manager_name: string | null
  executor_ids: string[]
  executor_names: string[]
  /** client has documents in Вчасно.ЕДО */
  vchasno: boolean
  is_reprint: boolean
  /** went into work by itself after the payment */
  auto_started?: boolean
  /** the status it was canceled from: what was already made is not returned */
  canceled_from?: OrderStatus
  is_urgent: boolean
  /** has a layout with preflight errors */
  preflight_warning: string | null
  /** orders from the new form: customer contact and payer company (null = personally) */
  contact_id?: string | null
  payer_company_id?: string | null
  /** made from an old order: what was paid there counts as received, without a receipt */
  baf?: OrderBaf | null
  /** reprint (брак): the original and why */
  reprint_of?: { number: string; reason: string; responsible: string; loss: number } | null
}

export interface OrderBaf {
  id: string
  number: string
  paid: number
  /** «Сума як у BAF», ₴ */
  discount?: number
  /** how it was paid there; unknown — as the new order */
  method?: PaymentMethod | null
  /** given back here; `returned` — the items, when there is no receipt to keep them */
  refunds?: Array<{ id: string; key?: string; number: string; amount: number; posting: Posting; returned?: ReturnedLine[] }>
}

/** Journal portion with cursor paging (CHANGELOG 02.12). */
export interface CursorPage<T> {
  total: number
  items: T[]
  next_cursor: string | null
}

export interface OrderListResponse {
  total: number
  items: Order[]
}

export type OrderColumnId = 'payment' | 'number' | 'client' | 'sum' | 'status' | 'branch' | 'delivery' | 'deadline' | 'manager' | 'executor' | 'channel'

export interface TableColumnSetting {
  id: OrderColumnId
  visible: boolean
  order: number
}

/** User tab of the orders journal (Orders-Tab-Add): PUT /users/me/order-tabs. */
export interface OrderTab {
  id: string
  name: string
  statuses: OrderStatus[]
  show_count: boolean
  order: number
}

/** Built-in tabs: «Очікують» (unaccepted client orders) and «Усі» (sidebar filters). */
export type OrderTabKey = 'pending' | 'all' | (string & {})

export interface TableSettings {
  columns: TableColumnSetting[]
}

export interface TransitionInfo {
  status: OrderStatus
  /** order ids allowed to move to this status */
  allowed: string[]
}

export interface ParticipantHit {
  id: string
  role: 'client' | 'manager' | 'exec'
  name: string
  sub: string
}

export interface ClientContact {
  id: string
  name: string
  phone: string | null
  email: string | null
  messengers: string[]
}

export interface ClientCompany {
  id: string
  kind: 'company' | 'person'
  name: string
  edrpou: string | null
  iban: string | null
  address: string | null
  vat: string
  contract: { number: string; terms: string; until: string; debt: number; limit: number; billing?: MergedRule } | null
  since: string
  orders_count: number
  orders_sum: number
  contacts: ClientContact[]
}

export interface ReferenceItem {
  id: string
  name: string
  sub?: string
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
  by_company: Array<FinanceTotals & { company_id: string; name: string; prev: FinanceTotals }>
  prev: FinanceTotals
}

export interface RevenuePoint {
  date: string
  revenue: number
  orders: number
  /** null — the month has no plan; 0 — a day off */
  plan: number | null
}

export interface RevenuePlan {
  month: string
  /** null — not set */
  amount: number | null
  distribution: 'even' | 'workdays'
  /** the last change first */
  history: Array<{ id: string; at: string; author: string; amount: number | null; distribution: 'even' | 'workdays' }>
}

export interface TopCategory {
  id: string
  name: string
  revenue: number
  /** orders */
  qty: number
  /** pieces in them */
  pieces: number
}

export type TopProduct = TopCategory

export interface ChannelStat {
  channel: SalesChannel
  orders: number
  revenue: number
}

export type AttentionReasonKind = 'overdue' | 'preflight' | 'unpaid' | 'payment'

export interface AttentionItem {
  /** of the bank operation in a row about money */
  order_id: string
  /** empty in a row about money */
  order_number: string
  customer_name: string
  status: OrderStatus | null
  reason_kind: AttentionReasonKind
  severity: 'error' | 'warning'
  reason: string
  /** where the reason is solved, when it is not the order itself */
  link?: string
}

export interface ReadyOrder {
  order_id: string
  order_number: string
  customer_name: string
  summary: string
}

export interface NavCounters {
  chats: number
  orders: number
  preflight: number
}
