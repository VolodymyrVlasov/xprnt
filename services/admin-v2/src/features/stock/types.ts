/** «Склад» — balances, stock documents and the inventory count (specs/44-stock.md). Mock contract. */
import type { Carrier, Cost } from '@/features/nomenclature/types'

export type StockUnit = 'sheet' | 'pcs' | 'mp'

/** what of the stock an order takes: sheets, pieces, m.p.; m² for the materials priced by the area */
export interface Consumption {
  itemId: number
  qty: number
}

/** an item in one size (a roll item — in one width) over the chosen branches */
export interface Balance {
  /** «itemId:sizeId» */
  id: string
  itemId: number
  sizeId: string
  name: string
  article: string
  groupId: string
  groupName: string
  size: string
  unit: StockUnit
  carrier: Carrier
  onHand: number
  reserved: number
  /** may be below zero */
  available: number
  lastAt: string | null
  /** roll items: open and new rolls of the width */
  rolls: Array<{ no: string; restMp: number; branchId: string }>
  /** on hand per branch when several are shown */
  byBranch: Record<string, number> | null
  inTransit: number
  /** roll items priced by the area: width, mm; null — the price is per unit of the stock */
  areaWidth: number | null
  /** the last «В упаковці» of a receipt; the length of a roll */
  perPack: number | null
  supplierId: string | null
  /** ₴ at cost, admin only */
  value: number | null
  /** cost of the item in ₴ (per m² with areaWidth), admin only */
  costUah: number | null
}
export interface BalancePage {
  total: number
  items: Balance[]
  next_cursor: string | null
  /** ₴ at cost of everything found, admin only */
  value: number | null
}

export type DocType = 'receipt' | 'writeoff' | 'order' | 'close' | 'count' | 'transfer'
export type DocState = 'draft' | 'counting' | 'transit' | 'posted' | 'canceled'

/** a change of the stock made by a posted document */
export interface StockLine {
  branchId: string
  itemId: number
  sizeId: string
  roll: string | null
  qty: number
  /** ₴ per unit of the stock when the document was posted */
  cost: number
}

export interface ReceiptLine {
  id: string
  itemId: number
  sizeId: string
  packs: number
  perPack: number
  /** ₴ per unit, per m² for the materials priced by the area; null — not entered yet */
  price: number | null
}
export interface ReceiptData {
  supplierId: string | null
  invoiceNo: string
  /** yyyy-MM-dd */
  date: string
  updateCost: boolean
  lines: ReceiptLine[]
}

export const COUNT_REASONS = ['Брак не списано', 'Помилка накладної', 'Помилка підрахунку', 'Інше'] as const
export type CountReason = (typeof COUNT_REASONS)[number]
export interface CountLine {
  id: string
  itemId: number
  sizeId: string
  roll: string | null
  /** as typed: «3*250+120» */
  text: string
  fact: number | null
  /** the books at the moment the fact was entered; live until then */
  book: number | null
  inWork: number | null
  who: string | null
  reason: CountReason | null
}
export type CountScope = 'all' | 'groups' | 'items'
export interface CountData {
  scope: CountScope
  showBook: boolean
  lines: CountLine[]
}

export interface TransferLine {
  id: string
  itemId: number
  sizeId: string
  /** a roll moves whole, with its number */
  roll: string | null
  qty: number
  received: number | null
}
export interface TransferData {
  toBranchId: string
  sent: { at: string; by: string } | null
  accepted: { at: string; by: string } | null
  lines: TransferLine[]
  /** write-off of what was lost on the way */
  lossNo: string | null
}

export interface StockDoc {
  id: string
  type: DocType
  number: string
  /** one branch — one stock; a transfer leaves from here */
  branchId: string
  state: DocState
  at: string
  author: string
  /** «Скасувати проведення»: both entries stay in the movement of the item */
  canceled: { at: string; by: string } | null
  comment: string
  /** write-off */
  reason: string | null
  lines: StockLine[]
  receipt: ReceiptData | null
  /** costs changed by the receipt, to put them back */
  costs: Array<{ itemId: number; from: Cost; to: Cost }>
  count: CountData | null
  transfer: TransferData | null
}

/** a row of «Документи» */
export interface DocRow {
  id: string
  type: DocType
  number: string
  state: DocState
  at: string
  author: string
  branchId: string
  summary: string
  /** ₴ at cost, admin only; null — not posted */
  amount: number | null
  /** order document: the number of its order */
  orderNo: string | null
  /** roll closing: the item of the roll */
  itemId: number | null
}
export interface DocPage {
  total: number
  items: DocRow[]
  next_cursor: string | null
}

export interface DocView extends DocRow {
  toBranchId: string | null
  comment: string
  reason: string | null
  lines: Array<Omit<StockLine, 'cost'> & { name: string; size: string; unit: StockUnit; amount: number | null }>
}

export interface ReceiptView extends DocRow, ReceiptData {
  comment: string
  /** the balances of the lines: name, unit, cost */
  items: Balance[]
  /** the same supplier and invoice in another document */
  duplicate: string | null
}
export interface ReceiptSave extends ReceiptData {
  branchId: string | null
  comment: string
  post: boolean
}

export interface CountRow {
  id: string
  name: string
  size: string
  groupId: string
  groupName: string
  roll: string | null
  unit: StockUnit
  text: string
  fact: number | null
  who: string | null
  reason: CountReason | null
  /** hidden from everyone but the admin when the count is blind */
  book: number | null
  inWork: number | null
  expected: number | null
  diff: number | null
  /** ₴ at cost, admin only */
  amount: number | null
}
export interface CountView {
  branchId: string
  id: string
  number: string
  state: DocState
  startedAt: string
  author: string
  showBook: boolean
  rows: CountRow[]
}

export const WRITEOFF_REASONS = ['Брак', 'Пошкоджено', 'Власні потреби', 'Інше'] as const
export interface WriteoffBody {
  branchId: string | null
  balanceId: string
  roll: string | null
  qty: number
  reason: string
  comment: string
}

/** material of an order that is already on the press: asked when the order is cancelled */
export interface OrderMaterial {
  balanceId: string
  name: string
  size: string
  unit: StockUnit
  qty: number
}

export interface TransferSave {
  fromBranchId: string
  toBranchId: string
  comment: string
  lines: Array<Omit<TransferLine, 'received'>>
  send: boolean
}
export interface TransferView extends DocRow, TransferData {
  comment: string
  items: Balance[]
  /** the person works at the branch it goes to */
  canAccept: boolean
}

export interface CountStart {
  branchId: string | null
  scope: CountScope
  groupIds: string[]
  balanceIds: string[]
  showBook: boolean
}
/** groups that lie on the stock, for the filters and a new count */
export interface StockGroup {
  id: string
  name: string
  count: number
  /** rows of a new count: each roll is a row of its own */
  countRows: number
}
