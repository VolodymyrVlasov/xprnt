/** Import from BAF (docs/admin-design/specs/39-baf-import.md). The server: order-service routes/baf.py. */
import type { Carrier, Group, Supplier } from '@/features/nomenclature/types'
import type { PaymentMethod } from '@/types'

/** «Клієнти», «Номенклатура», «Замовлення», «Вироби замовлень» */
export type BafKind = 'clients' | 'items' | 'orders' | 'lines'

/** what is already in the system: records are recognised by it */
export interface BafIndex {
  contacts: { id: string; name: string; phones: string[]; emails: string[]; bafCodes: string[]; companyIds: string[] }[]
  companies: { id: string; name: string; code: string | null; bafCodes: string[] }[]
  items: { id: number; name: string; article: string; groupId: string; bafCode: string | null }[]
  groups: Pick<Group, 'id' | 'name' | 'unit'>[]
  suppliers: Supplier[]
  /** `orderKey` of the imported orders */
  orders: string[]
}

// ---------------------------------------------------------------- what is written

export interface ContactPart {
  first: string
  last: string
  phones: string[]
  email: string
}
export interface CompanyPart {
  name: string
  fullName: string
  code: string
  iban: string
  address: string
}
/** the record a duplicate is added to: one of the system or an earlier row of the same import */
export interface MergeTarget {
  by: 'contact' | 'company'
  id?: string
  row?: string
}
export interface ClientRow {
  key: string
  bafCode: string
  note: string
  contact?: ContactPart
  company?: CompanyPart
  merge?: MergeTarget
  /** written although a similar one is known */
  duplicateOf?: string
}
export interface ItemRowIn {
  key: string
  bafCode: string
  name: string
  shortName: string
  description: string
  article: string
  supplier: string
  groupId: string
  carrier: Carrier
  /** sheet, mm; 0 × 0 — pieces */
  w: number
  h: number
  rollWidth: number
  /** ₴ in the unit of the group */
  cost: number
  /** sheets, pieces or running metres; null — the file has no column of the stock */
  stock: number | null
  /** a roll, m */
  rollLengthM: number
}
export interface BafLine {
  name: string
  qty: number
  unit: string
  price: number
  sum: number
}
export interface OrderRowIn {
  key: string
  number: string
  /** local date and time, «2026-12-22T14:05» */
  date: string
  client: { row?: string; contactId?: string; companyId?: string }
  total: number
  paid: number
  /** as it is written in BAF */
  state: string
  payment: string
  method: PaymentMethod | null
  manager: string
  deadline: string | null
  /** may be turned into a new order from the report */
  open: boolean
  lines: BafLine[]
}
/** what of the files is written */
export interface ImportLists {
  clients: ClientRow[]
  suppliers: { key: string; name: string }[]
  items: ItemRowIn[]
  orders: OrderRowIn[]
}
export interface ImportBody extends ImportLists {
  /** one for one set of rows: sent twice, it is written once */
  key: string
  /** names of the files, for the list of imports */
  files: string[]
}
export interface ImportCount {
  created: number
  updated: number
  /** already the same here */
  same: number
  /** left out by the server, the reason is in the notes */
  skipped: number
}
export type ImportCounts = Record<keyof ImportLists, ImportCount>
export type NoteKind = 'change' | 'kept' | 'warning' | 'skipped'
export interface ImportNote {
  list: keyof ImportLists
  code: string
  title: string
  kind: NoteKind
  text: string
}
/** of an import, or of what it would do (/baf/preview) */
export interface ImportResult extends ImportCounts {
  id: string | null
  /** how many notes of every kind; `notes` are the first of them */
  totals: Partial<Record<NoteKind, number>>
  notes: ImportNote[]
  /** where the stock goes, when there are several branches */
  branch: string | null
}
export interface ImportInfo extends ImportCounts {
  id: string
  at: string
  author: string
  files: string[]
  undoneAt: string | null
  undoneBy: string | null
  /** only the last one */
  canUndo: boolean
}

// ---------------------------------------------------------------- an old order

export interface BafOrder extends Omit<OrderRowIn, 'key' | 'client'> {
  id: string
  contactId: string | null
  companyId: string | null
  /** the order made from it */
  orderId: string | null
}
export interface BafOrderView extends BafOrder {
  contactName: string | null
  companyName: string | null
  orderNumber: string | null
}

/** a preview or an import that goes on in the background */
export interface BafJob {
  id: string
  /** false — a preview */
  write: boolean
  files: string[]
  state: 'running' | 'done' | 'failed'
  /** rows of the lists taken; all of them — the changes are being saved */
  done: number
  total: number
  result: ImportResult | null
  error: string | null
}
