/**
 * Import from BAF over the mock data, without HTTP. Records are recognised by the code of BAF; what is already in
 * the system is only filled in, so nothing typed by a person is lost. Old orders touch neither money nor stock.
 */
import type { BafIndex, BafOrder, BafOrderView, ClientRow, ImportLists, ItemRowIn, OrderRowIn } from '@/features/baf/types'
import { orderKey } from '@/features/baf/values'
import type { Item, Supplier } from '@/features/nomenclature/types'
import type { Order } from '@/types'
import type { Company, CompanyMember, Contact } from '@/types/clients'

import { MAIN_BRANCH } from './data/nomenclature'
import type { NomState } from './nomenclatureStore'

export interface BafDb {
  contacts: Contact[]
  clientCompanies: Company[]
  members: CompanyMember[]
  orders: Order[]
  bafOrders: BafOrder[]
}
export interface BafNom {
  state: Pick<NomState, 'items' | 'rolls' | 'groups'>
  suppliers: Supplier[]
}

const add = (list: string[] | undefined, code: string) => (code && !list?.includes(code) ? [...(list ?? []), code] : (list ?? []))
const values = (c: Contact, kind: 'phone' | 'email') => c.points.filter((p) => p.kind === kind).map((p) => p.value)

export const indexOf = (db: BafDb, nom: BafNom): BafIndex => ({
  contacts: db.contacts.map((c) => ({ id: c.id, name: c.name, phones: values(c, 'phone'), emails: values(c, 'email'), bafCodes: c.bafCodes ?? [], companyIds: db.members.filter((m) => m.contactId === c.id && !m.until).map((m) => m.companyId) })),
  companies: db.clientCompanies.map((c) => ({ id: c.id, name: c.name, code: c.code, bafCodes: c.bafCodes ?? [] })),
  items: nom.state.items.map((i) => ({ id: i.id, name: i.name, article: i.article, groupId: i.groupId, bafCode: i.bafCode ?? null })),
  groups: nom.state.groups.map((g) => ({ id: g.id, name: g.name, unit: g.unit })),
  suppliers: nom.suppliers,
  orders: db.bafOrders.map((o) => orderKey(o.number, o.date)),
})

// ---------------------------------------------------------------- clients

interface Written {
  contactId: string | null
  companyId: string | null
}

function writeClient(db: BafDb, r: ClientRow, done: Map<string, Written>, since: string): { ids: Written; created: boolean } {
  const target = r.merge && (r.merge.row ? { contactId: null, companyId: null, ...done.get(r.merge.row) } : { contactId: r.merge.by === 'contact' ? r.merge.id! : null, companyId: r.merge.by === 'company' ? r.merge.id! : null })
  const base = { addresses: [], balance: 0, ordersCount: 0, ordersSum: 0, lastOrderAt: null, managerName: null, since }
  let created = !r.merge

  let contact = db.contacts.find((c) => c.bafCodes?.includes(r.bafCode)) ?? (r.merge?.by === 'contact' ? db.contacts.find((c) => c.id === target?.contactId) : undefined)
  if (contact) created = false
  const from = r.contact
  if (from) {
    const points = [...from.phones.map((value) => ({ kind: 'phone' as const, value })), ...(from.email ? [{ kind: 'email' as const, value: from.email }] : [])]
    if (!contact && `${from.first}${from.last}`.trim() && points.length) {
      contact = { ...base, id: crypto.randomUUID(), name: `${from.first} ${from.last}`.trim(), points: [], note: r.note, duplicateOf: r.duplicateOf ?? null, contract: { id: crypto.randomUUID(), type: 'offer', number: 'Публічна оферта', date: since, terms: 'передоплата 100 %', limit: 0 } }
      db.contacts.push(contact)
    }
    if (contact) {
      const has = contact.points
      contact.points = [...has, ...points.filter((p) => !has.some((x) => x.kind === p.kind && x.value === p.value))]
      contact.note ||= r.note
    }
  }
  if (contact) contact.bafCodes = add(contact.bafCodes, r.bafCode)

  let company = db.clientCompanies.find((c) => c.bafCodes?.includes(r.bafCode)) ?? (r.merge?.by === 'company' ? db.clientCompanies.find((c) => c.id === target?.companyId) : undefined)
  if (company) created = false
  const legal = r.company
  if (legal) {
    if (!company) {
      company = { ...base, id: crypto.randomUUID(), name: legal.name, source: r.contact ? null : 'Імпорт з BAF', code: null, iban: null, bank: null, vat: null, tax: null, edo: false, address: null, duplicateOf: null, contract: null }
      db.clientCompanies.push(company)
    }
    company.fullName ||= legal.fullName
    company.code ||= legal.code || null
    company.iban ||= legal.iban || null
    company.address ||= legal.address || null
  }
  if (company) company.bafCodes = add(company.bafCodes, r.bafCode)

  if (contact && company && !db.members.some((m) => m.contactId === contact.id && m.companyId === company.id))
    db.members.push({ contactId: contact.id, companyId: company.id, role: 'контактна особа', isMain: !db.members.some((m) => m.contactId === contact.id && m.isMain && !m.until), since, until: null })
  const inherited = r.merge ? target : null
  return { ids: { contactId: contact?.id ?? inherited?.contactId ?? null, companyId: company?.id ?? (r.merge?.by === 'company' ? inherited?.companyId : null) ?? null }, created }
}

// ---------------------------------------------------------------- nomenclature

function supplierId(nom: BafNom, name: string): string | null {
  const need = name.trim()
  if (!need) return null
  const known = nom.suppliers.find((s) => s.name.toLowerCase() === need.toLowerCase())
  if (known) return known.id
  const created = { id: `sp-${crypto.randomUUID().slice(0, 8)}`, name: need }
  nom.suppliers.push(created)
  return created.id
}

function writeItem(nom: BafNom, r: ItemRowIn): boolean {
  const s = nom.state
  const fold = (x: string) => x.trim().toLowerCase()
  // a row without a code: by the article, then by the name, else it gets the next code
  const old = r.bafCode
    ? s.items.find((i) => i.bafCode === r.bafCode)
    : (s.items.find((i) => r.article !== '' && fold(i.article) === fold(r.article)) ?? s.items.find((i) => fold(i.name) === fold(r.name)))
  const code = r.bafCode || old?.bafCode || `N-${String(1 + Math.max(0, ...s.items.map((i) => Number(/^N-(\d+)$/.exec(i.bafCode ?? '')?.[1] ?? 0)))).padStart(5, '0')}`
  const roll = (id: number, width: number) => ({ id: `r-${id}-baf`, branchId: MAIN_BRANCH, no: `R-${String(id).padStart(4, '0')}`, width, lengthM: Math.max(r.rollLengthM, r.stock ?? 0), restMp: r.stock ?? 0, openedAt: null, status: 'new' as const })
  if (old) {
    old.bafCode = code
    if (r.article) old.article = r.article
    if (r.shortName) old.shortName = r.shortName
    if (r.description) old.description = r.description
    old.cost = { value: r.cost, currency: 'UAH' }
    old.supplierId ??= supplierId(nom, r.supplier)
    if (r.stock === null) return false
    if (old.carrier === 'sheet' && old.sizes[0]) old.sizes[0].stock = r.stock
    if (old.carrier === 'roll' && old.rollWidths[0]) {
      old.rollWidths[0].restMp = r.stock
      // the rolls opened here are counted by the documents, only the imported one follows BAF
      s.rolls[old.id] = [...(s.rolls[old.id] ?? []).filter((x) => x.id !== `r-${old.id}-baf`), ...((r.stock ?? 0) > 0 ? [roll(old.id, old.rollWidths[0].width)] : [])]
    }
    return false
  }
  const id = Math.max(0, ...s.items.map((i) => i.id)) + 1
  const item: Item = {
    id,
    article: r.article || code,
    name: r.name,
    shortName: r.shortName || r.name.replace(/ г\/м².*$/, ''),
    description: r.description,
    groupId: r.groupId,
    supplierId: supplierId(nom, r.supplier),
    carrier: r.carrier,
    cost: { value: r.cost, currency: 'UAH' },
    // prices, machines and coatings come from the group
    tiers: null,
    finishing: null,
    sizes: r.carrier === 'sheet' ? [{ id: 's0', w: r.w, h: r.h, stock: r.stock ?? 0 }] : [],
    rollWidths: r.carrier === 'roll' ? [{ id: `w${r.rollWidth}`, width: r.rollWidth, lengthM: r.rollLengthM, restMp: r.stock ?? 0 }] : [],
    roll: null,
    dryHours: null,
    underOrder: false,
    bafCode: code,
  }
  if (r.carrier === 'roll' && (r.stock ?? 0) > 0) s.rolls[id] = [roll(id, r.rollWidth)]
  s.items.push(item)
  return true
}

// ---------------------------------------------------------------- orders

function writeOrder(db: BafDb, r: OrderRowIn, done: Map<string, Written>, known: Map<string, BafOrder>): boolean {
  const ids = r.client.row ? done.get(r.client.row) : { contactId: r.client.contactId ?? null, companyId: r.client.companyId ?? null }
  const { key: _key, client: _client, ...data } = r
  const old = known.get(orderKey(r.number, r.date))
  if (old) {
    // the order made from it lives on its own
    Object.assign(old, data, { contactId: ids?.contactId ?? old.contactId, companyId: ids?.companyId ?? old.companyId })
    return false
  }
  db.bafOrders.push({ ...data, id: crypto.randomUUID(), contactId: ids?.contactId ?? null, companyId: ids?.companyId ?? null, orderId: null })
  return true
}

/** clients, then nomenclature, then orders: each next list refers to the previous ones */
export function importBaf(db: BafDb, nom: BafNom, body: ImportLists, at: Date): Record<keyof ImportLists, { created: number; updated: number }> {
  const since = `${String(at.getMonth() + 1).padStart(2, '0')}.${at.getFullYear()}`
  const done = new Map<string, Written>()
  const count = (made: boolean[]) => ({ created: made.filter(Boolean).length, updated: made.filter((x) => !x).length })
  const clients = body.clients.map((r) => {
    const w = writeClient(db, r, done, since)
    done.set(r.key, w.ids)
    return w.created
  })
  const suppliers = body.suppliers.map((s) => {
    const n = nom.suppliers.length
    supplierId(nom, s.name)
    return nom.suppliers.length > n
  })
  const groups = new Set(nom.state.groups.map((g) => g.id))
  const items = body.items.filter((i) => groups.has(i.groupId) || nom.state.items.some((x) => x.bafCode === i.bafCode)).map((r) => writeItem(nom, r))
  const known = new Map(db.bafOrders.map((o) => [orderKey(o.number, o.date), o]))
  const orders = body.orders.map((r) => writeOrder(db, r, done, known))
  return { clients: count(clients), suppliers: count(suppliers), items: count(items), orders: count(orders) }
}

// ---------------------------------------------------------------- an old order

export function bafView(db: BafDb, o: BafOrder): BafOrderView {
  const company = db.clientCompanies.find((c) => c.id === o.companyId)
  const contactId = o.contactId ?? (company ? (db.members.find((m) => m.companyId === company.id && !m.until)?.contactId ?? null) : null)
  const contact = db.contacts.find((c) => c.id === contactId)
  const made = o.orderId ? db.orders.find((x) => x.id === o.orderId) : undefined
  // a deleted order can be made again
  return { ...o, contactId: contact?.id ?? null, companyId: company?.id ?? null, contactName: contact?.name ?? null, companyName: company?.name ?? null, orderId: made?.id ?? null, orderNumber: made?.number ?? null }
}
export const bafOrdersOf = (db: BafDb, kind: 'contacts' | 'companies', id: string) => db.bafOrders.filter((o) => (kind === 'companies' ? o.companyId === id : o.contactId === id))
/** what of it was paid counts in the new order, but only for work that was not finished: a repeat is paid again */
export const carriedPayment = (o: BafOrder) => (o.open ? o.paid : 0)
