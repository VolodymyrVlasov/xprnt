/**
 * «Каса і Банк» (docs/admin-design/specs/33-cash-bank.md): payments, fiscal receipts, bank statements and the
 * connections of every own company. Mock contract, camelCase, ours until order-service has one.
 */
import type { CursorPage, PaymentMethod } from '@/types'

/** how the money came: `card` — the terminal, an app of monobank on a phone; `bank` — a transfer to the account (needs no receipt) */
export type PayWay = PaymentMethod

/** who posted a document. The system does it itself; a person may do the same by hand, then `manual` is true */
export interface Posting {
  author: string
  manual: boolean
  at: string
  /** why a person did it instead of the system */
  reason?: string
}

export interface Payment {
  id: string
  /** idempotency key of the form: the same form sent twice creates one payment */
  key?: string
  /** НР-00739 */
  number: string
  orderId: string
  companyId: string
  method: PayWay
  amount: number
  at: string
  /** transaction of the service or number of the bank document */
  externalId: string | null
  /** the operation of the statement that proves this payment */
  operationId: string | null
  posting: Posting
  /** when the service or the bank confirmed a payment entered by hand */
  confirmedAt?: string
  canceled: Posting | null
  refunds: Array<{ id: string; number: string; amount: number; posting: Posting }>
}

export type ReceiptKind = 'sale' | 'return' | 'cashIn' | 'cashOut'
export type ReceiptState = 'done' | 'error'

export interface Receipt {
  id: string
  key?: string
  /** unique tag of the request: Вчасно.Каса does not issue a second receipt for the same tag */
  tag: string
  /** fiscal number; null until it is issued */
  number: string | null
  kind: ReceiptKind
  state: ReceiptState
  companyId: string
  shiftId: string | null
  orderId: string | null
  method: PayWay
  amount: number
  at: string
  posting: Posting
  /** entered after it had been issued in the cabinet of the cash register */
  outside?: boolean
  error: ServiceError | null
  attempts: Array<{ at: string; author: string; ok: boolean }>
  /** return: the receipt it returns */
  sourceId: string | null
  comment?: string
  sentAt: string | null
}

export interface ServiceError {
  code: number | null
  text: string
}

export interface Shift {
  id: string
  companyId: string
  number: number
  openedAt: string
  closed: Posting | null
}

export interface ShiftTotals {
  count: number
  cashIn: number
  cashOut: number
  cash: number
  card: number
  returned: number
  /** money in the drawer */
  drawer: number
  /** receipts of the company that are not issued */
  failed: number
  failedSum: number
}
export interface ShiftView extends Shift, ShiftTotals {
  companyName: string
}
export interface CompanyShift {
  companyId: string
  companyName: string
  register: string
  /** money in the drawer: it stays there between the shifts */
  drawer: number
  /** left of the yearly limit; only for the admin, null — no limit */
  limitLeft?: number | null
  shift: ShiftView | null
}

// ---------------------------------------------------------------- bank

export type BankId = 'privat' | 'mono'
export interface Allocation {
  target: 'order' | 'merged'
  /** order id or the number of the super-order */
  id: string
  number: string
  amount: number
  paymentId: string | null
  posting: Posting
}

export interface BankOperation {
  id: string
  /** id of the bank: an operation is loaded once */
  externalId: string
  companyId: string
  bank: BankId
  /** last digits of the account */
  account: string
  documentNo: string
  at: string
  party: string
  partyCode: string | null
  purpose: string
  /** negative: the money went out */
  amount: number
  /** `payout` — money of LiqPay or monopay for the orders that are already paid */
  kind: 'income' | 'payout' | 'expense' | 'refund'
  /** entered by hand before the statement had it */
  manual?: Posting
  allocations: Allocation[]
  refunds: Array<{ amount: number; iban: string; purpose: string; reason: string; posting: Posting }>
}

/** follows from the allocations */
export type OperationState = 'new' | 'done' | 'over' | 'payout' | 'expense' | 'refund'

/** what the operation probably pays for: the person confirms it */
export interface Hint {
  target: Allocation['target']
  id: string
  number: string
  /** left to pay by the document */
  due: number
  why: string
}

export interface OperationRow extends BankOperation {
  companyName: string
  state: OperationState
  /** not allocated and not returned */
  left: number
  hint: Hint | null
}
export interface OperationView extends OperationRow {
  targets: Array<{ allocation: Allocation; contact: string; status: string | null; total: number }>
}

export interface Target {
  target: Allocation['target']
  id: string
  number: string
  client: string
  createdAt: string
  due: number
  /** the sum is the same as in the operation */
  same: boolean
}

// ---------------------------------------------------------------- views

export interface ReceiptRow extends Receipt {
  companyName: string
  orderNumber: string | null
  client: string | null
}
export interface ReceiptView extends ReceiptRow {
  register: string
  shiftNumber: number | null
  vat: number | null
  lines: Array<{ name: string; quantity: number; price: number; sum: number }>
  payment: Payment | null
  source: { id: string; number: string | null } | null
  returns: Array<{ id: string; number: string | null; amount: number; state: ReceiptState }>
  /** how much may still be returned */
  returnable: number
}

export interface ReceiptPage extends CursorPage<ReceiptRow> {
  facets: { companies: Record<string, number>; methods: Partial<Record<PayWay | 'service', number>>; states: Record<ReceiptState, number>; by: { system: number; manual: number } }
}

/** money of one order */
export interface OrderMoney {
  orderId: string
  number: string
  client: string
  companyId: string
  companyName: string
  method: PayWay | null
  /** ways the company of the order takes */
  ways: PayWay[]
  /** the payer has a contract: only then a part of the sum may be paid */
  onContract: boolean
  total: number
  received: number
  refunded: number
  due: number
  /** issued receipts without the returned ones */
  fiscalized: number
  /** received money that needs a receipt and has none */
  missing: number
  payments: Payment[]
  receipts: Receipt[]
}

// ---------------------------------------------------------------- settings

export type ServiceId = 'prro' | 'liqpay' | 'monopay' | 'privat' | 'mono'
export interface Connection {
  state: 'off' | 'on' | 'error'
  /** last characters of the key: the key itself never comes back from the server */
  keyEnd: string
  /** cash register or account */
  name: string
  test: boolean
  /** yyyy-MM-dd, statements: operations from this day */
  from: string | null
  error: ServiceError | null
}
/** form of a connection; an empty key leaves the saved one */
export interface NewConnection extends Pick<Connection, 'name' | 'test' | 'from'> {
  key: string
}
export interface MoneyRules {
  receiptAfterLiqpay: boolean
  receiptAfterMonopay: boolean
  sendReceipt: boolean
  closeShift: boolean
  closeAt: string
  allocateByNumber: boolean
  notifyUnknown: boolean
  /** ПриватБанк has no webhooks, the statement is asked for */
  pollMinutes: number
}
export interface MoneySettings {
  rules: MoneyRules
  /** company id → service */
  connections: Record<string, Partial<Record<ServiceId, Connection>>>
}

/** everything the section stores */
export interface MoneyData {
  payments: Payment[]
  receipts: Receipt[]
  shifts: Shift[]
  operations: BankOperation[]
  settings: MoneySettings
  /** MOCK: payments the services know about, whose notification was lost */
  gateway: Array<{ orderId: string; method: 'liqpay' | 'monopay'; externalId: string; amount: number; at: string }>
  /** MOCK: operations the bank gives on the next request of the statement */
  incoming: BankOperation[]
}
