import { delay, http, HttpResponse } from 'msw'

import type { User } from '@/types'
import type { CardRoles, ClientDuplicate, ClientFilter, ClientKind, ClientMerge, ClientOrderRow, ClientPage, ClientSearchResult, ClientTab, Company, CompanyMember, CompanyRow, CompanyView, Contact, ContactRow, ContactView, EdrResult } from '@/types/clients'

import { now } from '@/lib/clock'
import { formatInt } from '@/lib/format'

import { bafOrdersOf } from '../bafStore'
import { mergeChats } from '../chatModel'
import { debtOf, validOf } from '../contractStore'
import { db, saveDb } from '../db'
import { cardExtras, isClient, makeMissingCards, mergeRoles, renameSupplier, setRoles, supplierRows, suppliesOf, writeEmployee } from '../people'
import { API, cursorPage, error, handle } from './utils'

// Clients (specs/15-clients, specs/17-mclient). Mock contract — to be confirmed with the backend.

export const phoneOf = (c: Contact) => c.points.find((p) => p.kind === 'phone')?.value ?? null
const digits = (s: string) => s.replace(/\D/g, '')

/** under a contract the debt is counted from the orders — the same number as in the contract */
const balanceOf = (c: { id: string; balance: number }) => (validOf(db, c.id, now()) ? -debtOf(db, c.id, now()) : c.balance)

export function contactView(c: Contact, user: User): ContactView {
  const companies = db.members
    .filter((m) => m.contactId === c.id && !m.until)
    .map((m) => ({ company: db.clientCompanies.find((co) => co.id === m.companyId)!, role: m.role, isMain: m.isMain }))
    .filter((x) => x.company)
    .sort((a, b) => Number(b.isMain) - Number(a.isMain))
  return { ...c, balance: balanceOf(c), companies, ...cardExtras(user, 'contacts', c.id) }
}

export function companyView(co: Company, user: User): CompanyView {
  const members = db.members
    .filter((m) => m.companyId === co.id && !m.until)
    .map((m) => ({ contact: db.contacts.find((c) => c.id === m.contactId)!, role: m.role, isMain: Boolean(m.isMainContact) }))
    .filter((x) => x.contact)
    .sort((a, b) => Number(b.isMain) - Number(a.isMain))
  if (members[0] && !members.some((m) => m.isMain)) members[0].isMain = true
  return { ...co, balance: balanceOf(co), members, ...cardExtras(user, 'companies', co.id) }
}

const contactHit = (c: Contact) => ({
  id: c.id,
  name: c.name,
  phone: phoneOf(c),
  companies: membersOf(c.id).sort((a, b) => Number(b.isMain) - Number(a.isMain)).flatMap((m) => db.clientCompanies.find((co) => co.id === m.companyId)?.name ?? []),
  duplicate: Boolean(c.duplicateOf),
})
const companyHit = (co: Company) => ({ id: co.id, name: co.name, code: co.code, contactsCount: db.members.filter((m) => m.companyId === co.id && !m.until).length })

// ---------------------------------------------------------------- journal, screen, duplicates, EDR, merge (stage 5)

const MESSENGERS = ['viber', 'telegram', 'whatsapp'] as const
const membersOf = (contactId: string) => db.members.filter((m) => m.contactId === contactId && !m.until)
const contactsOfCompany = (companyId: string) => db.members.filter((m) => m.companyId === companyId && !m.until)

function contactRow(c: Contact): ContactRow {
  const ms = membersOf(c.id).sort((a, b) => Number(b.isMain) - Number(a.isMain))
  const main = ms[0] ? db.clientCompanies.find((x) => x.id === ms[0].companyId) : undefined
  return {
    id: c.id,
    name: c.name,
    phone: phoneOf(c),
    messengers: MESSENGERS.filter((k) => c.points.some((p) => p.kind === k)),
    telegram: c.points.find((p) => p.kind === 'telegram' && p.value.startsWith('@'))?.value ?? null,
    mainCompany: main?.name ?? null,
    companiesExtra: Math.max(0, ms.length - 1),
    balance: balanceOf(c),
    ordersSum: c.ordersSum,
    ordersCount: c.ordersCount,
    lastOrderAt: c.lastOrderAt,
    managerName: c.managerName,
    duplicateOf: c.duplicateOf,
  }
}

function companyRow(co: Company): CompanyRow {
  const ms = contactsOfCompany(co.id).sort((a, b) => Number(b.isMainContact ?? false) - Number(a.isMainContact ?? false))
  const main = ms[0] ? db.contacts.find((x) => x.id === ms[0].contactId) : undefined
  return {
    id: co.id,
    name: co.name,
    code: co.code,
    mainContact: main?.name ?? null,
    contactsExtra: Math.max(0, ms.length - 1),
    source: co.source ?? null,
    edo: co.edo,
    contract: co.contract ? (co.contract.type === 'offer' ? 'оферта' : `№ ${co.contract.number.replace(/^№\s*/u, '')}`) : null,
    balance: balanceOf(co),
    ordersSum: co.ordersSum,
    ordersCount: co.ordersCount,
    managerName: co.managerName,
    duplicateOf: co.duplicateOf,
  }
}

function clientPage(url: URL, rows: Array<ContactRow | CompanyRow>): ClientPage<ContactRow | CompanyRow> {
  const { next_cursor: nextCursor, ...page } = cursorPage(url, rows)
  return { ...page, nextCursor }
}

const DEFAULT_CLIENT_TABS: ClientTab[] = [{ id: 'ctab-regular', name: 'Постійні', kind: 'contacts', filter: { minOrders: 5 }, order: 0 }]
const userClientTabs = (uid: string) => db.clientTabs?.[uid] ?? DEFAULT_CLIENT_TABS

function parseClientFilter(url: URL, uid: string): { kind: ClientKind; f: ClientFilter } {
  const tab = url.searchParams.get('tab') ?? 'contacts'
  const custom = tab !== 'contacts' && tab !== 'companies' ? userClientTabs(uid).find((t) => t.id === tab) : undefined
  const kind: ClientKind = custom ? custom.kind : (tab as ClientKind)
  const f: ClientFilter = {
    ...(custom?.filter ?? {}),
    q: url.searchParams.get('q') ?? undefined,
    balance: (url.searchParams.get('balance') as ClientFilter['balance']) ?? custom?.filter.balance ?? 'all',
    companies: (url.searchParams.get('companies') as ClientFilter['companies']) ?? custom?.filter.companies ?? 'all',
  }
  return { kind, f }
}

function match(row: ContactRow | CompanyRow, f: ClientFilter, extra: string) {
  if (f.balance === 'debt' && row.balance >= 0) return false
  if (f.balance === 'overpaid' && row.balance <= 0) return false
  if (f.minOrders && row.ordersCount < f.minOrders) return false
  const q = (f.q ?? '').trim().toLowerCase()
  if (q) {
    const d = digits(q)
    if (!(row.name.toLowerCase().includes(q) || extra.toLowerCase().includes(q) || (d.length >= 3 && digits(extra).includes(d)))) return false
  }
  return true
}

function listClients(url: URL, uid: string) {
  const { kind, f } = parseClientFilter(url, uid)
  if (kind === 'contacts') {
    const rows = db.contacts
      .filter((c) => isClient(c.id))
      .map(contactRow)
      .filter((r) => match(r, f, `${r.phone ?? ''} ${r.mainCompany ?? ''} ${db.contacts.find((c) => c.id === r.id)?.points.map((p) => p.value).join(' ')}`))
      .filter((r) => f.companies === 'with' ? Boolean(r.mainCompany) : f.companies === 'personal' ? !r.mainCompany : true)
    return { kind, rows: rows.sort((a, b) => b.ordersSum - a.ordersSum) }
  }
  const rows = db.clientCompanies.filter((c) => isClient(c.id)).map(companyRow).filter((r) => match(r, f, `${r.code ?? ''} ${r.mainContact ?? ''}`))
  return { kind, rows: rows.sort((a, b) => b.ordersSum - a.ordersSum) }
}

/** possible duplicates: the same name, or a phone that differs by 1–2 digits, or the same email */
function duplicatesOf(b: { name?: string; phone?: string; email?: string; exclude?: string }): ClientDuplicate[] {
  const d = digits(b.phone ?? '')
  const near = (p: string) => {
    const x = digits(p)
    if (x.length !== d.length || d.length < 9) return false
    let diff = 0
    for (let i = 0; i < x.length; i++) if (x[i] !== d[i]) diff++
    return diff <= 2
  }
  return db.contacts
    .filter((c) => c.id !== b.exclude)
    .filter((c) => (b.name && c.name.toLowerCase() === b.name.trim().toLowerCase()) || (d && c.points.some((p) => p.kind === 'phone' && near(p.value))) || (b.email && c.points.some((p) => p.kind === 'email' && p.value === b.email)))
    .slice(0, 3)
    .map((c) => ({ id: c.id, name: c.name, phone: phoneOf(c), code: null, companies: contactHit(c).companies, exact: Boolean((d && c.points.some((p) => p.kind === 'phone' && digits(p.value) === d)) || (b.email && c.points.some((p) => p.kind === 'email' && p.value === b.email))) }))
}

const EDR: Record<string, EdrResult> = {
  '43918204': { code: '43918204', name: 'ТОВ «Кавова гільдія»', fullName: 'Товариство з обмеженою відповідальністю «Кавова гільдія»', address: '01001, м. Київ, вул. Хрещатик, 22, оф. 5', head: 'Мельник Ірина Петрівна', vat: true },
}

// ---------------------------------------------------------------- writes

interface NewClient {
  contact?: Partial<Contact> & { name: string }
  company?: Partial<Company> & { name: string }
  linkContactId?: string
  linkCompanyId?: string
  role?: string
  supplier?: ClientKind
  client?: boolean
}
interface MemberInput {
  contactId: string
  companyId: string
  role?: string
  isMain?: boolean
  isMainContact?: boolean
  until?: string | null
}

const nameOf = (u: User) => `${u.name} ${u.lastname ?? ''}`.trim()
const monthOf = (d: Date) => new Intl.DateTimeFormat('uk-UA', { month: '2-digit', year: 'numeric' }).format(d)

function log(id: string, user: User, text: string, sub?: string) {
  db.clientEvents = { ...db.clientEvents, [id]: [{ id: crypto.randomUUID(), at: now().toISOString(), author: nameOf(user), text, sub }, ...(db.clientEvents?.[id] ?? [])] }
}

function link(user: User, b: MemberInput): CompanyMember {
  let m = db.members.find((x) => x.contactId === b.contactId && x.companyId === b.companyId)
  const was = m && !m.until
  if (!m) {
    m = { contactId: b.contactId, companyId: b.companyId, role: 'контактна особа', isMain: !db.members.some((x) => x.contactId === b.contactId && x.isMain && !x.until), since: new Date().toISOString().slice(0, 10), until: null }
    db.members.push(m)
  }
  if (b.role !== undefined) m.role = b.role
  m.until = b.until ?? null
  if (b.isMain) for (const x of db.members) if (x.contactId === b.contactId) x.isMain = x === m
  if (b.isMainContact) for (const x of db.members) if (x.companyId === b.companyId) x.isMainContact = x === m
  if (Boolean(was) === Boolean(m.until)) {
    log(b.contactId, user, `${m.until ? 'Відвʼязано від компанії' : 'Привʼязано до компанії'} «${db.clientCompanies.find((c) => c.id === b.companyId)?.name}»`)
    log(b.companyId, user, `${m.until ? 'Відвʼязано контакт' : 'Привʼязано контакт'} «${db.contacts.find((c) => c.id === b.contactId)?.name}»`)
  }
  return m
}

/** what a contact and a company have in common: the name, the lists, the money, the links, the contracts */
function mergeCommon(keep: Contact | Company, drop: Contact | Company, b: ClientMerge, mine: 'contactId' | 'companyId', other: 'contactId' | 'companyId') {
  if (b.fields.includes('name')) keep.name = drop.name
  if (b.fields.includes('manager')) keep.managerName = drop.managerName
  keep.addresses = [...keep.addresses, ...drop.addresses.filter((a) => !keep.addresses.some((k) => k.label === a.label)).map((a) => ({ ...a, isDefault: !keep.addresses.length && a.isDefault }))]
  keep.ordersCount += drop.ordersCount
  keep.ordersSum += drop.ordersSum
  for (const m of db.members.filter((x) => x[mine] === drop.id)) if (!db.members.some((x) => x[mine] === keep.id && x[other] === m[other])) m[mine] = keep.id
  db.members = db.members.filter((x) => x[mine] !== drop.id)
  for (const x of db.contractBook.contracts) if (x.buyerId === drop.id) x.buyerId = keep.id
  if (drop.bafCodes) keep.bafCodes = [...new Set([...(keep.bafCodes ?? []), ...drop.bafCodes])]
}

/** `base` — another address for the sections that still need the sample clients (SAMPLE_CLIENTS) */
export const clientsHandlers = (base = API) =>
  [
  // «Контакт · Платник» search: ПІБ, телефон, назва, ЄДРПОУ → two columns; empty q → recent order clients
  http.get(
    `${base}/clients/search`,
    handle(({ url }) => {
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const d = digits(q)
      let contacts: Contact[]
      let companies: Company[]
      if (!q) {
        const recent = [...new Set(db.orders.slice(0, 60).map((o) => o.customer_id))]
        companies = recent.map((id) => db.clientCompanies.find((c) => c.id === id)).filter((c): c is Company => Boolean(c))
        contacts = recent
          .map((id) => db.contacts.find((c) => c.id === id) ?? db.contacts.find((c) => db.members.some((m) => m.companyId === id && m.contactId === c.id && m.isMain)))
          .filter((c): c is Contact => Boolean(c))
      } else {
        makeMissingCards()
        contacts = db.contacts.filter((c) => c.name.toLowerCase().includes(q) || (d.length >= 3 && c.points.some((p) => digits(p.value).includes(d))))
        companies = db.clientCompanies.filter((c) => c.name.toLowerCase().includes(q) || (d.length >= 3 && (c.code ?? '').includes(d)))
      }
      const res: ClientSearchResult = { contacts: [...new Set(contacts)].slice(0, 6).map(contactHit), companies: [...new Set(companies)].slice(0, 6).map(companyHit) }
      return HttpResponse.json(res)
    }),
  ),
  http.get(
    `${base}/contacts/:id`,
    handle(({ params, user }) => {
      makeMissingCards()
      const c = db.contacts.find((x) => x.id === params.id)
      return c ? HttpResponse.json(contactView(c, user)) : error(404, 'Контакт не знайдено')
    }),
  ),
  http.get(
    `${base}/companies/:id`,
    handle(({ params, user }) => {
      makeMissingCards()
      const co = db.clientCompanies.find((x) => x.id === params.id)
      return co ? HttpResponse.json(companyView(co, user)) : error(404, 'Компанію не знайдено')
    }),
  ),
  http.get(
    `${base}/contacts`,
    handle(({ url, user }) => {
      const { rows } = listClients(url, user.id)
      return HttpResponse.json(clientPage(url, rows))
    }),
  ),
  http.get(
    `${base}/companies`,
    handle(({ url, user }) => {
      url.searchParams.set('tab', url.searchParams.get('tab') ?? 'companies')
      const { rows } = listClients(url, user.id)
      return HttpResponse.json(clientPage(url, rows))
    }),
  ),
  http.get(
    `${base}/clients/count`,
    handle(({ url, user }) => HttpResponse.json({ count: listClients(url, user.id).rows.length })),
  ),
  http.get(`${base}/users/me/client-tabs`, handle(({ user }) => HttpResponse.json(userClientTabs(user.id)))),
  http.put(
    `${base}/users/me/client-tabs`,
    handle(async ({ request, user }) => {
      const tabs = (await request.json()) as ClientTab[]
      db.clientTabs = { ...(db.clientTabs ?? {}), [user.id]: tabs.map((t, i) => ({ ...t, order: i })) }
      saveDb()
      return HttpResponse.json(db.clientTabs[user.id])
    }),
  ),
  http.get(
    `${base}/contacts/duplicates`,
    handle(({ url }) =>
      HttpResponse.json(duplicatesOf({ name: url.searchParams.get('name') ?? undefined, phone: url.searchParams.get('phone') ?? undefined, email: url.searchParams.get('email') ?? undefined, exclude: url.searchParams.get('exclude') ?? undefined })),
    ),
  ),
  http.get(
    `${base}/companies/duplicates`,
    handle(({ url }) => {
      const code = url.searchParams.get('code')
      const found = db.clientCompanies.filter((c) => code && c.code === code && c.id !== url.searchParams.get('exclude'))
      return HttpResponse.json(found.slice(0, 3).map((c): ClientDuplicate => ({ id: c.id, name: c.name, phone: c.phone ?? null, code: c.code, companies: [], exact: true })))
    }),
  ),
  http.get(
    `${base}/edr/:code`,
    handle(async ({ params }) => {
      await delay(500)
      const code = String(params.code)
      const r = EDR[code] ?? (code.length === 8 && Number(code[7]) % 2 === 0 ? { code, name: `ТОВ «Компанія ${code.slice(-3)}»`, fullName: `Товариство з обмеженою відповідальністю «Компанія ${code.slice(-3)}»`, address: '01001, м. Київ, вул. Велика Васильківська, 14', head: 'Коваленко Олег Миколайович', vat: true } : null)
      return r ? HttpResponse.json(r) : error(404, 'Немає в ЄДР')
    }),
  ),
  // New client: contact (+ new company) in one go
  http.post(
    `${base}/clients`,
    handle(async ({ request, user }) => {
      const b = (await request.json()) as NewClient
      if (!b.contact && !b.company) return error(422, 'Вкажіть контакт або компанію')
      if (b.company && !b.contact && !b.linkContactId && b.supplier !== 'companies') return error(422, 'Додайте контакт компанії')
      const since = monthOf(new Date())
      const contact: Contact | null = b.contact
        ? { id: crypto.randomUUID(), name: b.contact.name.trim(), points: b.contact.points ?? [], addresses: b.contact.addresses ?? [], balance: 0, ordersCount: 0, ordersSum: 0, lastOrderAt: null, managerName: nameOf(user), since, duplicateOf: null, contract: { id: crypto.randomUUID(), type: 'offer', number: 'Публічна оферта', date: since, terms: 'передоплата 100 %', limit: 0 } }
        : null
      if (contact) {
        db.contacts.unshift(contact)
        log(contact.id, user, 'Контакт створено')
      }
      let company: Company | null = null
      if (b.company) {
        company = { code: null, iban: null, vat: null, tax: null, edo: false, address: null, addresses: [], ...b.company, id: crypto.randomUUID(), name: b.company.name.trim(), balance: 0, ordersCount: 0, ordersSum: 0, lastOrderAt: null, managerName: nameOf(user), since, source: null, duplicateOf: null, contract: null }
        db.clientCompanies.unshift(company)
        log(company.id, user, 'Компанію створено')
      }
      const own = b.supplier === 'contacts' ? contact : b.supplier === 'companies' ? company : null
      const no = own && setRoles(b.supplier!, own, { supplier: true, client: b.client ?? true }, false)
      if (no) return error(409, no)
      const contactId = contact?.id ?? b.linkContactId ?? null
      const companyId = company?.id ?? b.linkCompanyId ?? null
      if (contactId && companyId) link(user, { contactId, companyId, role: b.role })
      saveDb()
      return HttpResponse.json({ contactId, companyId }, { status: 201 })
    }),
  ),
  http.put(
    `${base}/contacts/:id`,
    handle(async ({ params, request, user }) => {
      const c = db.contacts.find((x) => x.id === params.id)
      if (!c) return error(404, 'Контакт не знайдено')
      const { lastname, ...b } = (await request.json()) as Partial<Contact> & { lastname?: string }
      const next = { ...c, name: b.name ?? c.name, points: b.points ?? c.points, addresses: b.addresses ?? c.addresses }
      const no = writeEmployee(user, c, next, lastname)
      if (no) return error(no.startsWith('Вкажіть') || no.startsWith('Для') ? 422 : 403, no)
      Object.assign(c, next)
      renameSupplier('contacts', c)
      log(c.id, user, 'Змінено дані')
      saveDb()
      return HttpResponse.json(contactView(c, user))
    }),
  ),
  http.put(
    `${base}/companies/:id`,
    handle(async ({ params, request, user }) => {
      const co = db.clientCompanies.find((x) => x.id === params.id)
      if (!co) return error(404, 'Компанію не знайдено')
      const b = (await request.json()) as Partial<Company>
      for (const k of ['name', 'fullName', 'code', 'iban', 'address', 'email', 'phone', 'vat', 'tax', 'edo', 'addresses'] as const) if (b[k] !== undefined) (co as unknown as Record<string, unknown>)[k] = b[k]
      renameSupplier('companies', co)
      log(co.id, user, 'Змінено дані')
      saveDb()
      return HttpResponse.json(companyView(co, user))
    }),
  ),
  // «Клієнт» and «Постачальник» of a card
  ...(['contacts', 'companies'] as const).map((kind) =>
    http.put(
      `${base}/${kind}/:id/roles`,
      handle(async ({ params, request, user }) => {
        const c = (kind === 'contacts' ? db.contacts : db.clientCompanies).find((x) => x.id === params.id)
        if (!c) return error(404, 'Картку не знайдено')
        const no = setRoles(kind, c, (await request.json()) as CardRoles, c.ordersCount > 0 || Boolean(c.contract))
        if (no) return error(409, no)
        log(c.id, user, 'Змінено ролі')
        saveDb()
        return HttpResponse.json(kind === 'contacts' ? contactView(c as Contact, user) : companyView(c as Company, user))
      }),
    ),
  ),
  http.get(`${base}/clients/suppliers`, handle(({ url }) => HttpResponse.json(supplierRows(url.searchParams.get('q') ?? '')))),
  http.get(`${base}/clients/:kind/:id/supplies`, handle(({ params, user }) => HttpResponse.json(suppliesOf(user, params.kind as ClientKind, String(params.id))))),
  // link / unlink / role of a membership
  http.put(
    `${base}/members`,
    handle(async ({ request, user }) => {
      const m = link(user, (await request.json()) as MemberInput)
      saveDb()
      return HttpResponse.json(m)
    }),
  ),
  http.get(`${base}/clients/:kind/:id/history`, handle(({ params }) => HttpResponse.json(db.clientEvents?.[String(params.id)] ?? []))),
  // «Замовлення (N)» tab of the client screen
  http.get(
    `${base}/clients/:kind/:id/orders`,
    handle(({ params }) => {
      const id = String(params.id)
      const os = db.orders.filter((o) => (params.kind === 'companies' ? o.customer_id === id || o.payer_company_id === id : o.contact_id === id || o.customer_id === id || db.members.some((m) => m.contactId === id && m.isMain && m.companyId === o.customer_id && o.contact_name !== 'приватна особа')))
      // old orders stand among ours by date, with the state they had in BAF
      const old = bafOrdersOf(db, params.kind === 'companies' ? 'companies' : 'contacts', id).map((o): ClientOrderRow => ({ id: o.id, number: o.number, createdAt: new Date(o.date).toISOString(), status: null, bafState: o.state, total: o.total, summary: o.lines.length ? `${o.lines[0].name}, ${formatInt(o.lines[0].qty)} ${o.lines[0].unit}${o.lines.length > 1 ? ` · ще ${o.lines.length - 1}` : ''}` : '—' }))
      const rows = [...os.map((o): ClientOrderRow => ({ id: o.id, number: o.number, createdAt: o.created_at, status: o.status, bafState: null, total: Number(o.total_price), summary: o.summary })), ...old]
      return HttpResponse.json(rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 500))
    }),
  ),
  // Merge duplicates: keep one record, chosen field values, union of lists, references rewritten
  http.post(
    `${base}/contacts/merge`,
    handle(async ({ request, user }) => {
      const b = (await request.json()) as ClientMerge
      const keep = db.contacts.find((c) => c.id === b.keepId)
      const drop = db.contacts.find((c) => c.id === b.mergeId)
      if (!keep || !drop) return error(404, 'Контакт не знайдено')
      const no = mergeRoles('contacts', keep.id, drop.id)
      if (no) return error(409, no)
      await delay(800)
      const first = (['phone', 'email'] as const).map((kind) => (b.fields.includes(kind) ? drop : keep).points.find((p) => p.kind === kind)).filter((p) => p !== undefined)
      keep.points = [...first, ...keep.points, ...drop.points].filter((p, i, a) => a.findIndex((q) => q.kind === p.kind && q.value === p.value) === i)
      mergeCommon(keep, drop, b, 'contactId', 'companyId')
      for (const o of db.orders) if (o.contact_id === drop.id) o.contact_id = keep.id
      for (const o of db.bafOrders) if (o.contactId === drop.id) o.contactId = keep.id
      mergeChats(keep.id, drop.id)
      db.contacts = db.contacts.filter((c) => c.id !== drop.id)
      for (const c of db.contacts) if (c.duplicateOf === drop.id || c.duplicateOf === keep.id) c.duplicateOf = null
      log(keep.id, user, `Обʼєднано з «${drop.name}»`)
      saveDb()
      return HttpResponse.json(contactView(keep, user))
    }),
  ),
  http.post(
    `${base}/companies/merge`,
    handle(async ({ request, user }) => {
      const b = (await request.json()) as ClientMerge
      const keep = db.clientCompanies.find((c) => c.id === b.keepId)
      const drop = db.clientCompanies.find((c) => c.id === b.mergeId)
      if (!keep || !drop) return error(404, 'Компанію не знайдено')
      mergeRoles('companies', keep.id, drop.id)
      await delay(800)
      for (const k of ['code', 'email', 'phone', 'iban'] as const) if (b.fields.includes(k)) keep[k] = drop[k] ?? null
      keep.fullName ||= drop.fullName
      keep.address ||= drop.address
      mergeCommon(keep, drop, b, 'companyId', 'contactId')
      for (const o of db.orders) {
        if (o.customer_id === drop.id) Object.assign(o, { customer_id: keep.id, customer_name: keep.name })
        if (o.payer_company_id === drop.id) o.payer_company_id = keep.id
      }
      for (const o of db.superOrders) if (o.payerId === drop.id) o.payerId = keep.id
      for (const o of db.bafOrders) if (o.companyId === drop.id) o.companyId = keep.id
      db.clientCompanies = db.clientCompanies.filter((c) => c.id !== drop.id)
      for (const c of db.clientCompanies) if (c.duplicateOf === drop.id || c.duplicateOf === keep.id) c.duplicateOf = null
      log(keep.id, user, `Обʼєднано з «${drop.name}»`)
      saveDb()
      return HttpResponse.json(companyView(keep, user))
    }),
  ),
  ]
    // specific routes (/contacts/duplicates…) must match before /contacts/:id and /companies/:id
    .sort((a, b) => Number(String(a.info.path).endsWith('/:id')) - Number(String(b.info.path).endsWith('/:id')))
