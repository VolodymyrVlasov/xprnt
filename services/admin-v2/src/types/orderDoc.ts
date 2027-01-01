import type { ChatFile } from '@/features/chats/types'
import type { OrderMergedInfo } from '@/features/merged/types'
import type { OrderItem } from '@/components/order/types'

import type { Order, OrderStatus } from './index'

/**
 * Order document (specs/21-detail, 11-odocs). Mock contract — to be confirmed with the backend.
 */

export interface DocItem extends OrderItem {
  /** executor marked the item ready (partial completion, Order-Detail-Executor) */
  ready?: boolean
}

export interface OrderComment {
  id: string
  order_id: string
  author: string
  role?: string
  text: string
  file?: ChatFile
  created_at: string
  /** system entries (state change, return with a reason, «Виріб 2 готовий», reprint) — centred, grey */
  system?: boolean
}

export interface ReprintInfo {
  /** original order number */
  number: string
  reason: string
  responsible: string
  /** cost of the loss, ₴ */
  loss: number
}

export interface OrderDoc extends Order {
  items: DocItem[]
  comments: OrderComment[]
  /** customer contact + payer company (null = personally) for «Контакт · Платник» */
  client: { contact_id: string | null; payer_company_id: string | null }
  reprint_of: ReprintInfo | null
  /** payer works under a contract (moving into production without payment is allowed) */
  on_contract: boolean
  /** why the unpaid order cannot start; a debt above the limit does not stop the admin */
  start_block: { text: string; adminMay: boolean } | null
  /** why it is not ready to be printed (preflight, imposition); the server only */
  print_block?: { text: string; adminMay: boolean } | null
  /** the order is in a super-order: one invoice and payment there */
  merged: OrderMergedInfo | null
  /** an order of a branch the person does not work in */
  view_only: boolean
}

export type HistoryGroup = 'status' | 'payment' | 'documents' | 'production' | 'comments' | 'delivery'

export interface OrderEvent {
  id: string
  at: string
  author: string
  /** «Клієнт · сайт», «Платіжний шлюз», «ПРРО · каса №1», «Менеджер», «Допечатка»… */
  role?: string
  /** automated systems (Префлайт, Імпозинг) render as a compact log line */
  system?: boolean
  group: HistoryGroup | 'origin' | 'finish'
  text: string
  from?: OrderStatus
  to?: OrderStatus
  /** field change: old value (struck through) → new */
  old?: string
  new?: string
  /** «Звіт» link of automated systems (preflight / imposition) */
  link?: string
  /** stages skipped by a jump forward */
  skipped?: OrderStatus[]
}

export interface OrderHistory {
  number: string
  origin: { type: 'client' | 'manager'; channel: string; author: string; at: string }
  finish: { type: 'issue' | 'ship' | 'running'; at: string | null; status: OrderStatus }
  duration_min: number
  events: OrderEvent[]
}

export type RelatedType = 'baf' | 'merged' | 'payment' | 'refund' | 'fiscal' | 'fiscal_return' | 'repeat' | 'reprint' | 'ttn'

export interface RelatedDoc {
  id: string
  type: RelatedType
  number: string
  datetime: string
  amount: number | null
  state: string
  source: string
  url: string
  note?: string
  /** payment cancelled as an erroneous posting: amount struck through, not counted */
  canceled?: boolean
  children: RelatedDoc[]
}

export interface RelatedResponse {
  number: string
  summary: { received: number; refunded: number; balance: number; fiscalized: number; /** paid in BAF: the receipt was issued there */ carried: number }
  tree: RelatedDoc[]
}

export interface PreflightCheck {
  name: string
  expected: string
  actual: string
  status: 'ok' | 'warn' | 'error'
}

/** one page of an uploaded file, as the preview shows it */
export interface PreflightPageView {
  label: string
  /** a picture of the page; null — the format cannot be shown */
  preview: string | null
  /** the size of a PDF page; null — a picture has none of its own */
  mm: { w: number; h: number } | null
  /** the checks of this page that did not pass */
  problems: PreflightCheck[]
}

export interface PreflightReport {
  id: string
  order: string
  client: string
  item: string
  qty: number
  unit: string
  file: string
  /** url — the uploaded file; null — there is no file behind the name */
  files: Array<{ name: string; url: string | null }>
  pages: PreflightPageView[]
  /** the item without bleed, the bleed and the safe zone, mm; null — no lines are drawn over the preview */
  frame: { w: number; h: number; bleed: number; safe: number } | null
  profile: string
  started_by: string
  started_at: string
  duration_ms: number
  /** approved — with an error a person has accepted */
  result: 'ok' | 'warn' | 'error' | 'approved'
  approved: { by: string; at: string; reason: string } | null
  /** the file may be replaced, checked and approved until printing starts */
  open: boolean
  checks: PreflightCheck[]
  log: string[]
}

export interface ImpositionReport {
  id: string
  order: string
  item: string
  qty: number
  sheet: { w: number; h: number; name: string }
  printable: { w: number; h: number }
  item_size: { w: number; h: number }
  bleed: number
  gap: number
  layout: { cols: number; rows: number; rotated: boolean }
  per_sheet: number
  sheets: number
  overs: number
  utilization: number
  machine: string
  duplex: boolean
  round: boolean
  /** set by hand or repeated; null — made by the system when the order went into production */
  done: { by: string; at: string } | null
  open: boolean
  /** the cutting file has no name with an extension yet: its format is not chosen */
  files: Array<{ label: string; name: string; url?: string }>
  log: string[]
}
