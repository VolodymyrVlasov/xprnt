/**
 * «Зведені замовлення» (docs/admin-design/specs/29-merged-orders.md): orders of one payer collected for one
 * invoice. Mock contract, camelCase, ours until order-service has one.
 */
import type { OrderStatus } from '@/types'

/** when the invoice is due to be issued; comes from the payer's contract, a hint only: nothing is issued by itself */
export type MergedRule = { kind: 'manual' } | { kind: 'period'; every: 'month' | 'twoWeeks' } | { kind: 'sum'; amount: number }

/** derived from the invoice and the payments, never set by hand */
export type MergedState = 'open' | 'invoiced' | 'partial' | 'paid'

export type MergedChannel = 'email' | 'edo' | 'telegram'
export type MergedPayMethod = 'bank' | 'cash' | 'card'

export interface MergedInvoice {
  number: string
  /** seller organization */
  companyId: string
  companyName: string
  /** yyyy-MM-dd */
  date: string
  dueDate: string
  amount: number
  channels: MergedChannel[]
  sentAt: string | null
  /** why it did not go by the last channel */
  problem?: string | null
}

export interface MergedPayment {
  id: string
  number: string
  method: MergedPayMethod
  at: string
  amount: number
  /** it is a line of a statement: canceled in «Банк» */
  fromBank?: boolean
}

export interface MergedEvent {
  id: string
  at: string
  author: string
  text: string
  sub?: string
}

/** stored document; its orders are linked by `Order.super_order_id = number` */
export interface SuperOrder {
  number: string
  createdAt: string
  payerId: string
  payerName: string
  /** null: «<payer> · <period>», follows the orders */
  title: string | null
  managerName: string
  rule: MergedRule
  invoice: MergedInvoice | null
  payments: MergedPayment[]
  /** ids of orders closed by the payments of this document (the others may be paid on their own) */
  covered: string[]
  history: MergedEvent[]
}

export interface MergedRow {
  number: string
  createdAt: string
  payerId: string
  payerName: string
  contactName: string | null
  title: string
  managerName: string
  /** creation dates of the first and the last order */
  from: string | null
  to: string | null
  ordersCount: number
  /** without the canceled and returned ones, the oldest first: what is printed */
  orderNumbers: string[]
  total: number
  received: number
  /** left to pay */
  due: number
  state: MergedState
  rule: MergedRule
  /** end of the collecting period (rule «period»), ISO */
  ruleEndsAt: string | null
  /** the condition of the invoice is met: time to issue it */
  ready: boolean
  overdue: boolean
  invoice: MergedInvoice | null
}

export interface MergedOrder {
  id: string
  number: string
  createdAt: string
  contactName: string
  status: OrderStatus
  deadline: string | null
  sum: number
  paid: boolean
  /** covered by the payments so far */
  paidAmount: number
  /** canceled or returned after it was added: not counted */
  excluded: boolean
}

export interface MergedView extends MergedRow {
  orders: MergedOrder[]
  payments: MergedPayment[]
  contract: string | null
  contractId: string | null
  /** the terms of the contract for the invoice: who sells, working days to pay */
  sellerId: string | null
  payDays: number | null
  /** tax system of the payer; null — a private person */
  /** the sum of the orders is no longer the sum of the invoice */
  changedTo: number | null
  /** channels the payer has, with the address */
  channels: Array<{ id: MergedChannel; address: string }>
}

/** short data of the document for the order it contains */
export interface OrderMergedInfo {
  number: string
  state: MergedState
  payerName: string
  from: string | null
  to: string | null
  ordersCount: number
  total: number
  rule: MergedRule
  ruleEndsAt: string | null
  invoice: MergedInvoice | null
  /** how much of this order is covered */
  paidAmount: number
  /** the order was paid on its own, not through the document */
  ownPayment: boolean
}

export interface MergedPayer {
  id: string
  name: string
  contactName: string | null
  contract: string | null
  rule: MergedRule
  unpaidCount: number
  unpaidSum: number
}

export interface MergedCandidate {
  id: string
  number: string
  createdAt: string
  status: OrderStatus
  sum: number
}

export interface MergedFacets {
  states: Record<MergedState, number>
  managers: string[]
}

export type MergedTab = 'open' | 'due' | 'all'
export type MergedSort = 'created_desc' | 'created_asc' | 'due_asc' | 'due_desc'
