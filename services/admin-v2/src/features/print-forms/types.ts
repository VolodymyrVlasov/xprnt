import type { Currency } from '@/features/companies/types'
/**
 * «Друковані форми» (docs/admin-design/specs/34-print-forms.md): sheets for orders, super-orders, clients and
 * receipts. Mock contract, camelCase, ours until order-service has one.
 */
import type { ReceiptView } from '@/features/money/types'

export type OrderForm = 'invoice' | 'waybill' | 'ttn' | 'label' | 'receipt'
export type FormKind = OrderForm | 'reconciliation'

export interface PrintSeller {
  id: string
  /** «ФОП Власов В. Є.» */
  shortName: string
  /** «Фізична особа-підприємець Власов Володимир Євгенович» */
  fullName: string
  codeLabel: string
  /** empty — not entered in the company card yet, see `missing` */
  code: string
  vatCode: string
  vat: boolean
  /** «Платник єдиного податку 2 групи, не є платником ПДВ» */
  taxText: string
  address: string
  phone: string
  /** who signs: a ФОП or the director of a ТОВ */
  signerPost: string
  signer: string
  /** sells by the public offer */
  offer: boolean
  /** the main one first */
  accounts: string[]
  /** currencies of the accounts that are not hryvnia alone, by IBAN */
  currencies?: Record<string, Currency[]>
  /** requisites that are not filled in */
  missing: string[]
}

export interface PrintBranch {
  name: string
  city: string
  address: string
  phone: string
}

export interface PrintBuyer {
  name: string
  shortName: string
  code: string | null
  address: string | null
  phone: string | null
  /** «08/2025 від 15.09.2025»; a public offer is not a contract */
  contract: string | null
  /** the company that has signed it */
  contractSeller: string | null
}

export interface PrintLine {
  /** goods with their parameters, without operations */
  name: string
  /** for a label: «Наліпка кругла Ø 50 мм» */
  label: string
  quantity: number
  unit: string
  /** after all discounts; null — the role does not see prices */
  sum: number | null
  /** super-order: the order of the line */
  order?: string
}

/** a form that has been made: the next print opens it again with the same number and date */
export interface IssuedForm {
  kind: OrderForm
  /** number of the order or the super-order */
  ref: string
  number: string
  /** yyyy-MM-dd */
  date: string
  companyId: string
  at: string
  author: string
  /** sent to the client through Вчасно.ЕДО */
  sent?: { at: string; author: string }
  /** the order as it was then, for the server only */
  state?: string
  /** the order has changed since */
  changed?: boolean
}

export type OrderDocKind = 'invoice' | 'waybill'
/** the documents of an order paid by bank transfer (Doc-Order) */
export interface OrderDocRow {
  kind: OrderDocKind
  number: string
  /** yyyy-MM-dd; null — the waybill of an order that is not ready yet */
  date: string | null
  made: { at: string; author: string } | null
  sent: { at: string; author: string } | null
  changed: boolean
  /** may go through Вчасно.ЕДО */
  edo: boolean
}

export interface PrintDoc {
  /** who hands the goods over */
  branch: PrintBranch
  /** number of the order or the super-order */
  ref: string
  merged: boolean
  /** the super-order of an order: the invoice is there */
  superOrder: string | null
  companyId: string
  buyer: PrintBuyer
  lines: PrintLine[]
  total: number | null
  ttn: string | null
  /** yyyy-MM-dd the forms are made with first; without one — today */
  dates?: Partial<Record<FormKind, string>>
  /** where the goods go, for the ТТН of an own car */
  deliveryAddress: string
  /** the invoice of a super-order: issued there, nothing in it changes here */
  invoice: { number: string; date: string; dueDate: string; companyId: string } | null
  issued: IssuedForm[]
  /** only issued ones, the latest first */
  receipts: ReceiptView[]
}

export interface PrintPack {
  sellers: PrintSeller[]
  docs: PrintDoc[]
}

export interface PrintReceipts {
  sellers: PrintSeller[]
  branch: PrintBranch
  receipts: ReceiptView[]
}

export interface ReconRow {
  /** yyyy-MM-dd */
  date: string
  text: string
  /** goods handed over */
  debit: number
  /** money received; a refund is negative */
  credit: number
}

export interface Reconciliation {
  sellers: PrintSeller[]
  branch: PrintBranch
  companyId: string
  buyer: PrintBuyer
  from: string
  to: string
  /** positive — the client owes */
  opening: number
  rows: ReconRow[]
}

export type PrintTarget =
  | { type: 'orders'; form: OrderForm; refs: string[] }
  | { type: 'merged'; form: 'invoice' | 'waybill'; ref: string }
  | { type: 'client'; clientId: string; name: string }
  /** prints at once, without the window */
  | { type: 'receipt'; id: string; change: number }
