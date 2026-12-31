/**
 * Clients (specs/15-clients, CHANGELOG 04–07.12): a CONTACT is a person, a COMPANY is a payer;
 * many-to-many through company_members (role, isMain, isMainContact, since, until). The contract of
 * order-service (schemas/clients.py).
 */
import type { PayTerms } from '@/features/contracts/types'
import type { DocState } from '@/features/stock/types'
import type { MergedRule } from '@/features/merged/types'

import type { OrderStatus } from './index'

export type ContactPointKind = 'phone' | 'email' | 'telegram' | 'viber' | 'whatsapp' | 'instagram'

/** phones / messengers / emails as one list (CHANGELOG 06.12: contact_points) */
export interface ContactPoint {
  kind: ContactPointKind
  value: string
}

export interface DeliveryAddress {
  id: string
  /** «НП Київ, відд. №12» */
  label: string
  type: 'np' | 'pickup' | 'taxi'
  isDefault: boolean
}

/** Contract / public offer — a separate document linked to the client; payment terms live in it. */
export interface Contract {
  id: string
  type: 'offer' | 'standard' | 'custom'
  number: string
  date: string
  terms: string
  limit: number
  /** when one invoice for the collected orders is issued (super-orders) */
  billing?: MergedRule
  /** how the buyer pays, and the own company that has signed it (features/contracts) */
  pay?: PayTerms
  sellerId?: string
}

export interface Contact {
  id: string
  name: string
  points: ContactPoint[]
  addresses: DeliveryAddress[]
  /** − debt, + prepayment, ₴ */
  balance: number
  ordersCount: number
  ordersSum: number
  lastOrderAt: string | null
  managerName: string | null
  since: string
  note?: string
  /** possible duplicate of another contact (yellow triangle on the avatar) */
  duplicateOf: string | null
  contract: Contract | null
  /** codes in BAF the record was imported by; several after a merge */
  bafCodes?: string[]
}

export interface Company {
  id: string
  /** name with the legal form as free text: «ТОВ «Кавова гільдія»», «ФОП Лисенко С. О.» */
  name: string
  fullName?: string
  email?: string | null
  phone?: string | null
  /** created by the system without a contact: «Імпорт банку», «Вчасно.ЕДО» */
  source?: string | null
  /** ЄДРПОУ / ІПН — optional, not unique */
  code: string | null
  iban: string | null
  bank?: string | null
  /** null — not known */
  vat: boolean | null
  /** single tax or the general system; null — not known */
  tax: 'single' | 'general' | null
  edo: boolean
  address: string | null
  addresses: DeliveryAddress[]
  balance: number
  ordersCount: number
  ordersSum: number
  lastOrderAt: string | null
  managerName: string | null
  since: string
  duplicateOf: string | null
  contract: Contract | null
  /** codes in BAF the record was imported by; several after a merge */
  bafCodes?: string[]
}

export interface CompanyMember {
  contactId: string
  companyId: string
  /** «директор», «бухгалтер», «контактна особа» */
  role: string
  /** the main company of the contact */
  isMain: boolean
  /** the main contact of the company; when nobody is marked, the first one is */
  isMainContact?: boolean
  since: string
  until: string | null
}

export type CardRole = 'client' | 'employee' | 'supplier'
/** «Постачання» of the card */
export interface Supplier {
  id: string
  /** positions of the nomenclature it brings */
  items: number
  receipts: number
  lastAt: string | null
  /** ₴ of this year; null — only for those who see the finance */
  yearSum: number | null
}
export type LockedField = 'name' | 'phone' | 'email'
/** what a card of a contact or a company has besides the data of a client */
export interface CardExtras {
  roles: CardRole[]
  supplier: Supplier | null
}
/** PUT /contacts|companies/:id/roles; «Працівник» is given in «Робота» */
export interface CardRoles {
  client?: boolean
  supplier?: boolean
}
/** a row of «Постачальники» */
export interface SupplierRow {
  id: string
  kind: ClientKind
  clientId: string
  name: string
  isClient: boolean
  phone: string | null
  mainContact: string | null
  items: number
  lastAt: string | null
}
/** a receipt of the stock on the card of its supplier */
export interface Supply {
  id: string
  number: string
  at: string
  state: DocState
  invoiceNo: string | null
  summary: string
  amount: number | null
}

export interface ContactView extends Contact, CardExtras {
  /** of an employee: the id in «Працівники», the surname inside the name and what this user may not change */
  employeeId?: string | null
  lastname?: string | null
  locked?: LockedField[]
  /** `isMain` — the main company of this contact */
  companies: Array<{ company: Company; role: string; isMain: boolean }>
}

export interface CompanyView extends Company, CardExtras {
  /** `isMain` — the main contact of this company */
  members: Array<{ contact: Contact; role: string; isMain: boolean }>
}

export interface ClientSearchResult {
  contacts: Array<{ id: string; name: string; phone: string | null; companies: string[]; duplicate: boolean }>
  companies: Array<{ id: string; name: string; code: string | null; contactsCount: number }>
}

/** «Замовлення» of the client screen: ours and the ones imported from BAF */
export interface ClientOrderRow {
  id: string
  number: string
  createdAt: string
  /** null — an order of BAF */
  status: OrderStatus | null
  bafState: string | null
  total: number
  summary: string
}

/** Row of the contacts journal (Clients-Contacts) */
export interface ContactRow {
  id: string
  name: string
  phone: string | null
  messengers: Array<'viber' | 'telegram' | 'whatsapp'>
  telegram: string | null
  mainCompany: string | null
  companiesExtra: number
  balance: number
  ordersSum: number
  ordersCount: number
  lastOrderAt: string | null
  managerName: string | null
  duplicateOf: string | null
}

/** Row of the companies journal (Clients-Companies) */
export interface CompanyRow {
  id: string
  name: string
  code: string | null
  mainContact: string | null
  contactsExtra: number
  /** created by the system (bank import, Вчасно.ЕДО) without a contact */
  source: string | null
  edo: boolean
  contract: string | null
  balance: number
  ordersSum: number
  ordersCount: number
  managerName: string | null
  duplicateOf: string | null
}

export type ClientKind = 'contacts' | 'companies'

/** a journal page of clients */
export interface ClientPage<T> {
  total: number
  items: T[]
  nextCursor: string | null
}

/** a record that looks like the one being entered; `exact` — the same phone, e-mail or code */
export interface ClientDuplicate {
  id: string
  name: string
  phone: string | null
  code: string | null
  companies: string[]
  exact: boolean
}

/** «Обʼєднати дублікати»: the values chosen from the record that goes away, by field; the rest stays */
export interface ClientMerge {
  keepId: string
  mergeId: string
  fields: string[]
}

/** saved filter tab of the clients journal («Постійні», «З боргом») */
export interface ClientTab {
  id: string
  name: string
  kind: ClientKind
  filter: ClientFilter
  order: number
}

export interface ClientFilter {
  q?: string
  balance?: 'all' | 'debt' | 'overpaid'
  companies?: 'all' | 'with' | 'personal'
  minOrders?: number
}

export interface EdrResult {
  code: string
  name: string
  fullName: string
  address: string
  head: string | null
  vat: boolean
}
