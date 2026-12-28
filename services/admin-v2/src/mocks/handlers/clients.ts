import { delay, http, HttpResponse } from 'msw'

import type { ClientFilter, ClientKind, ClientSearchResult, ClientTab, Company, CompanyRow, CompanyView, ClientOrderRow, Contact, ContactRow, ContactView, EdrResult } from '@/types/clients'

import { now } from '@/lib/clock'
import { formatInt } from '@/lib/format'

import { bafOrdersOf } from '../bafStore'
import { mergeChats } from '../chatModel'
import { debtOf, validOf } from '../contractStore'
import { db, saveDb } from '../db'
import { API, cursorPage, error, handle } from './utils'

// Clients (specs/15-clients, specs/17-mclient). Mock contract — to be confirmed with the backend.

export const phoneOf = (c: Contact) => c.points.find((p) => p.kind === 'phone')?.value ?? null
const digits = (s: string) => s.replace(/\D/g, '')

/** under a contract the debt is counted from the orders — the same number as in the contract */
const balanceOf = (c: { id: string; balance: number }) => (validOf(db, c.id, now()) ? -debtOf(db, c.id, now()) : c.balance)

export function contactView(c: Contact): ContactView {
  const companies = db.members
    .filter((m) => m.contact_id === c.id && !m.until)
    .map((m) => ({ company: db.clientCompanies.find((co) => co.id === m.company_id)!, role: m.role, is_main: m.is_main }))
    .filter((x) => x.company)
    .sort((a, b) => Number(b.is_main) - Number(a.is_main))
  return { ...c, balance: balanceOf(c), companies }
}

export function companyView(co: Company): CompanyView {
  const members = db.members
    .filter((m) => m.company_id === co.id && !m.until)
    .map((m) => ({ contact: db.contacts.find((c) => c.id === m.contact_id)!, role: m.role, is_main: m.is_main }))
    .filter((x) => x.contact)
  return { ...co, balance: balanceOf(co), members }
}

const contactHit = (c: Contact) => ({
  id: c.id,
  name: c.name,
  phone: phoneOf(c),
  companies: contactView(c).companies.map((x) => x.company.name),
  duplicate: Boolean(c.duplicate_of),
})
const companyHit = (co: Company) => ({ id: co.id, name: co.name, code: co.code, contacts_count: db.members.filter((m) => m.company_id === co.id && !m.until).length })

export const clientsHandlers = [
  // «Контакт · Платник» search: ПІБ, телефон, назва, ЄДРПОУ → two columns; empty q → recent order clients
  http.get(
    `${API}/clients/search`,
    handle(({ url }) => {
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const d = digits(q)
      let contacts: Contact[]
      let companies: Company[]
      if (!q) {
        const recent = [...new Set(db.orders.slice(0, 60).map((o) => o.customer_id))]
        companies = recent.map((id) => db.clientCompanies.find((c) => c.id === id)).filter((c): c is Company => Boolean(c))
        contacts = recent
          .map((id) => db.contacts.find((c) => c.id === id) ?? db.contacts.find((c) => db.members.some((m) => m.company_id === id && m.contact_id === c.id && m.is_main)))
          .filter((c): c is Contact => Boolean(c))
      } else {
        contacts = db.contacts.filter((c) => !c.archived && (c.name.toLowerCase().includes(q) || (d.length >= 3 && c.points.some((p) => digits(p.value).includes(d)))))
        companies = db.clientCompanies.filter((c) => !c.archived && (c.name.toLowerCase().includes(q) || (d.length >= 3 && (c.code ?? '').includes(d))))
      }
      const res: ClientSearchResult = { contacts: [...new Set(contacts)].slice(0, 6).map(contactHit), companies: [...new Set(companies)].slice(0, 6).map(companyHit) }
      return HttpResponse.json(res)
    }),
  ),
  http.get(
    `${API}/contacts/:id`,
    handle(({ params }) => {
      const c = db.contacts.find((x) => x.id === params.id)
      return c ? HttpResponse.json(contactView(c)) : error(404, 'Контакт не знайдено')
    }),
  ),
  http.get(
    `${API}/companies/:id`,
    handle(({ params }) => {
      const co = db.clientCompanies.find((x) => x.id === params.id)
      return co ? HttpResponse.json(companyView(co)) : error(404, 'Компанію не знайдено')
    }),
  ),
]

// ---------------------------------------------------------------- journal, screen, duplicates, EDR, merge (stage 5)

const MESSENGERS = ['viber', 'telegram', 'whatsapp'] as const
const membersOf = (contactId: string) => db.members.filter((m) => m.contact_id === contactId && !m.until)
const contactsOfCompany = (companyId: string) => db.members.filter((m) => m.company_id === companyId && !m.until)

function contactRow(c: Contact): ContactRow {
  const ms = membersOf(c.id).sort((a, b) => Number(b.is_main) - Number(a.is_main))
  const main = ms[0] ? db.clientCompanies.find((x) => x.id === ms[0].company_id) : undefined
  return {
    id: c.id,
    name: c.name,
    phone: phoneOf(c),
    messengers: MESSENGERS.filter((k) => c.points.some((p) => p.kind === k)),
    telegram: c.points.find((p) => p.kind === 'telegram' && p.value.startsWith('@'))?.value ?? null,
    main_company: main?.name ?? null,
    companies_extra: Math.max(0, ms.length - 1),
    balance: balanceOf(c),
    orders_sum: c.orders_sum,
    orders_count: c.orders_count,
    last_order_at: c.last_order_at,
    manager_name: c.manager_name,
    duplicate_of: c.duplicate_of,
    archived: c.archived,
  }
}

function companyRow(co: Company): CompanyRow {
  const ms = contactsOfCompany(co.id).sort((a, b) => Number(b.is_main) - Number(a.is_main))
  const main = ms[0] ? db.contacts.find((x) => x.id === ms[0].contact_id) : undefined
  return {
    id: co.id,
    name: co.name,
    code: co.code,
    main_contact: main?.name ?? null,
    contacts_extra: Math.max(0, ms.length - 1),
    source: co.source ?? null,
    edo: co.edo,
    contract: co.contract ? (co.contract.type === 'offer' ? 'оферта' : `№ ${co.contract.number.replace(/^№\s*/u, '')}`) : null,
    balance: balanceOf(co),
    orders_sum: co.orders_sum,
    orders_count: co.orders_count,
    manager_name: co.manager_name,
    duplicate_of: co.duplicate_of,
    archived: co.archived,
  }
}

const DEFAULT_CLIENT_TABS: ClientTab[] = [{ id: 'ctab-regular', name: 'Постійні', kind: 'contacts', filter: { min_orders: 5 }, order: 0 }]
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
    archived: url.searchParams.get('archived') === '1',
  }
  return { kind, f }
}

function match(row: ContactRow | CompanyRow, f: ClientFilter, extra: string) {
  if (Boolean(f.archived) !== row.archived) return false
  if (f.balance === 'debt' && row.balance >= 0) return false
  if (f.balance === 'overpaid' && row.balance <= 0) return false
  if (f.min_orders && row.orders_count < f.min_orders) return false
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
      .map(contactRow)
      .filter((r) => match(r, f, `${r.phone ?? ''} ${r.main_company ?? ''} ${db.contacts.find((c) => c.id === r.id)?.points.map((p) => p.value).join(' ')}`))
      .filter((r) => f.companies === 'with' ? Boolean(r.main_company) : f.companies === 'personal' ? !r.main_company : true)
    return { kind, rows: rows.sort((a, b) => b.orders_sum - a.orders_sum) }
  }
  const rows = db.clientCompanies.map(companyRow).filter((r) => match(r, f, `${r.code ?? ''} ${r.main_contact ?? ''}`))
  return { kind, rows: rows.sort((a, b) => b.orders_sum - a.orders_sum) }
}

/** possible duplicates: the same name, or a phone that differs by 1–2 digits, or the same email */
function duplicatesOf(b: { name?: string; phone?: string; email?: string; exclude?: string }) {
  const d = digits(b.phone ?? '')
  const near = (p: string) => {
    const x = digits(p)
    if (x.length !== d.length || d.length < 9) return false
    let diff = 0
    for (let i = 0; i < x.length; i++) if (x[i] !== d[i]) diff++
    return diff <= 2
  }
  return db.contacts
    .filter((c) => c.id !== b.exclude && !c.archived)
    .filter((c) => (b.name && c.name.toLowerCase() === b.name.trim().toLowerCase()) || (d && c.points.some((p) => p.kind === 'phone' && near(p.value))) || (b.email && c.points.some((p) => p.kind === 'email' && p.value === b.email)))
    .slice(0, 3)
    .map((c) => ({ ...contactHit(c), exact: Boolean(d && c.points.some((p) => p.kind === 'phone' && digits(p.value) === d)) }))
}

const EDR: Record<string, EdrResult> = {
  '43918204': { code: '43918204', name: 'ТОВ «Кавова гільдія»', full_name: 'Товариство з обмеженою відповідальністю «Кавова гільдія»', address: '01001, м. Київ, вул. Хрещатик, 22, оф. 5', head: 'Мельник Ірина Петрівна', vat: true },
}

clientsHandlers.push(
  http.get(
    `${API}/contacts`,
    handle(({ url, user }) => {
      const { rows } = listClients(url, user.id)
      return HttpResponse.json(cursorPage<ContactRow | CompanyRow>(url, rows))
    }),
  ),
  http.get(
    `${API}/companies`,
    handle(({ url, user }) => {
      url.searchParams.set('tab', url.searchParams.get('tab') ?? 'companies')
      const { rows } = listClients(url, user.id)
      return HttpResponse.json(cursorPage<ContactRow | CompanyRow>(url, rows))
    }),
  ),
  http.get(
    `${API}/clients/count`,
    handle(({ url, user }) => HttpResponse.json({ count: listClients(url, user.id).rows.length })),
  ),
  http.get(`${API}/users/me/client-tabs`, handle(({ user }) => HttpResponse.json(userClientTabs(user.id)))),
  http.put(
    `${API}/users/me/client-tabs`,
    handle(async ({ request, user }) => {
      const tabs = (await request.json()) as ClientTab[]
      db.clientTabs = { ...(db.clientTabs ?? {}), [user.id]: tabs.map((t, i) => ({ ...t, order: i })) }
      saveDb()
      return HttpResponse.json(db.clientTabs[user.id])
    }),
  ),
  http.get(
    `${API}/contacts/duplicates`,
    handle(({ url }) =>
      HttpResponse.json(duplicatesOf({ name: url.searchParams.get('name') ?? undefined, phone: url.searchParams.get('phone') ?? undefined, email: url.searchParams.get('email') ?? undefined, exclude: url.searchParams.get('exclude') ?? undefined })),
    ),
  ),
  http.get(
    `${API}/edr/:code`,
    handle(async ({ params }) => {
      await delay(500)
      const code = String(params.code)
      const r = EDR[code] ?? (code.length === 8 && Number(code[7]) % 2 === 0 ? { code, name: `ТОВ «Компанія ${code.slice(-3)}»`, full_name: `Товариство з обмеженою відповідальністю «Компанія ${code.slice(-3)}»`, address: '01001, м. Київ, вул. Велика Васильківська, 14', head: 'Коваленко Олег Миколайович', vat: true } : null)
      return r ? HttpResponse.json(r) : error(404, 'Немає в ЄДР')
    }),
  ),
  // New client: contact (+ new company) in one go
  http.post(
    `${API}/clients`,
    handle(async ({ request, user }) => {
      const b = (await request.json()) as { contact?: Partial<Contact> & { name: string }; company?: Partial<Company> & { name: string }; link_company_id?: string; role?: string }
      if (!b.contact?.name?.trim() && !b.company?.name?.trim()) return error(422, 'Вкажіть контакт або компанію')
      if (b.company && !b.contact && !b.link_company_id) return error(422, 'Компанія з інтерфейсу — щонайменше з 1 контактом')
      const since = new Intl.DateTimeFormat('uk-UA', { month: '2-digit', year: 'numeric' }).format(new Date())
      const contact: Contact | null = b.contact
        ? { id: crypto.randomUUID(), name: b.contact.name.trim(), points: b.contact.points ?? [], addresses: b.contact.addresses ?? [], balance: 0, orders_count: 0, orders_sum: 0, last_order_at: null, manager_name: `${user.name} ${user.lastname ?? ''}`.trim(), since, note: '', duplicate_of: null, archived: false, contract: { id: crypto.randomUUID(), type: 'offer', number: 'Публічна оферта', date: since, terms: 'передоплата 100 %', limit: 0 } }
        : null
      if (contact) db.contacts.unshift(contact)
      let company: Company | null = null
      if (b.company?.name?.trim()) {
        company = { ...db.clientCompanies[0], ...b.company, id: crypto.randomUUID(), name: b.company.name.trim(), balance: 0, orders_count: 0, orders_sum: 0, last_order_at: null, since, source: null, duplicate_of: null, archived: false, addresses: b.company.addresses ?? [], contract: null } as Company
        db.clientCompanies.unshift(company)
      }
      const companyId = company?.id ?? b.link_company_id
      if (contact && companyId) db.members.push({ contact_id: contact.id, company_id: companyId, role: b.role ?? 'контактна особа', is_main: true, since, until: null })
      saveDb()
      return HttpResponse.json({ contact_id: contact?.id ?? null, company_id: companyId ?? null }, { status: 201 })
    }),
  ),
  http.put(
    `${API}/contacts/:id`,
    handle(async ({ params, request }) => {
      const c = db.contacts.find((x) => x.id === params.id)
      if (!c) return error(404, 'Контакт не знайдено')
      const b = (await request.json()) as Partial<Contact>
      Object.assign(c, { name: b.name ?? c.name, points: b.points ?? c.points, addresses: b.addresses ?? c.addresses })
      saveDb()
      return HttpResponse.json(contactView(c))
    }),
  ),
  http.put(
    `${API}/companies/:id`,
    handle(async ({ params, request }) => {
      const co = db.clientCompanies.find((x) => x.id === params.id)
      if (!co) return error(404, 'Компанію не знайдено')
      const b = (await request.json()) as Partial<Company>
      for (const k of ['name', 'full_name', 'code', 'iban', 'address', 'email', 'phone', 'vat', 'tax', 'edo', 'addresses'] as const) if (b[k] !== undefined) (co as unknown as Record<string, unknown>)[k] = b[k]
      saveDb()
      return HttpResponse.json(companyView(co))
    }),
  ),
  // link / unlink / role of a membership
  http.put(
    `${API}/members`,
    handle(async ({ request }) => {
      const b = (await request.json()) as { contact_id: string; company_id: string; role?: string; is_main?: boolean; until?: string | null }
      let m = db.members.find((x) => x.contact_id === b.contact_id && x.company_id === b.company_id)
      if (!m) {
        m = { contact_id: b.contact_id, company_id: b.company_id, role: b.role ?? 'контактна особа', is_main: false, since: new Date().toISOString().slice(0, 10), until: null }
        db.members.push(m)
      }
      if (b.role !== undefined) m.role = b.role
      if (b.until !== undefined) m.until = b.until
      if (b.is_main) for (const x of db.members) if (x.contact_id === b.contact_id) x.is_main = x === m
      saveDb()
      return HttpResponse.json(m)
    }),
  ),
  http.post(
    `${API}/:kind/:id/archive`,
    handle(({ params }) => {
      const list = params.kind === 'contacts' ? db.contacts : params.kind === 'companies' ? db.clientCompanies : null
      const x = list?.find((r) => r.id === params.id)
      if (!x) return error(404, 'Не знайдено')
      x.archived = true
      saveDb()
      return HttpResponse.json({ ok: true })
    }),
  ),
  // «Замовлення (N)» tab of the client screen
  http.get(
    `${API}/clients/:kind/:id/orders`,
    handle(({ params }) => {
      const id = String(params.id)
      const os = db.orders.filter((o) => (params.kind === 'companies' ? o.customer_id === id || o.payer_company_id === id : o.contact_id === id || o.customer_id === id || db.members.some((m) => m.contact_id === id && m.is_main && m.company_id === o.customer_id && o.contact_name !== 'приватна особа')))
      // old orders stand among ours by date, with the state they had in BAF
      const old = bafOrdersOf(db, params.kind === 'companies' ? 'companies' : 'contacts', id).map((o): ClientOrderRow => ({ id: o.id, number: o.number, created_at: new Date(o.date).toISOString(), status: null, bafState: o.state, total: o.total, summary: o.lines.length ? `${o.lines[0].name}, ${formatInt(o.lines[0].qty)} ${o.lines[0].unit}${o.lines.length > 1 ? ` · ще ${o.lines.length - 1}` : ''}` : '—' }))
      const rows = [...os.map((o): ClientOrderRow => ({ id: o.id, number: o.number, created_at: o.created_at, status: o.status, bafState: null, total: Number(o.total_price), summary: o.summary })), ...old]
      return HttpResponse.json(rows.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 500))
    }),
  ),
  // Merge duplicates: keep one record, chosen field values, union of lists, references rewritten
  http.post(
    `${API}/contacts/merge`,
    handle(async ({ request }) => {
      const b = (await request.json()) as { keep_id: string; drop_id: string; name: string; phone: string | null; email: string | null; manager: string | null }
      const keep = db.contacts.find((c) => c.id === b.keep_id)
      const drop = db.contacts.find((c) => c.id === b.drop_id)
      if (!keep || !drop) return error(404, 'Контакт не знайдено')
      await delay(800)
      const others = [...keep.points, ...drop.points].filter((p) => !(p.kind === 'phone' && p.value === b.phone) && !(p.kind === 'email' && p.value === b.email))
      keep.name = b.name
      keep.points = [...(b.phone ? [{ kind: 'phone' as const, value: b.phone }] : []), ...(b.email ? [{ kind: 'email' as const, value: b.email }] : []), ...others.filter((p, i, a) => a.findIndex((q) => q.kind === p.kind && q.value === p.value) === i)]
      keep.addresses = [...keep.addresses, ...drop.addresses.filter((a) => !keep.addresses.some((k) => k.label === a.label))]
      keep.manager_name = b.manager
      keep.orders_count += drop.orders_count
      keep.orders_sum += drop.orders_sum
      for (const m of db.members.filter((x) => x.contact_id === drop.id)) if (!db.members.some((x) => x.contact_id === keep.id && x.company_id === m.company_id)) m.contact_id = keep.id
      for (const o of db.orders) if (o.contact_id === drop.id) o.contact_id = keep.id
      for (const x of db.contractBook.contracts) if (x.buyerId === drop.id) x.buyerId = keep.id
      for (const o of db.bafOrders) if (o.contactId === drop.id) o.contactId = keep.id
      if (drop.bafCodes) keep.bafCodes = [...new Set([...(keep.bafCodes ?? []), ...drop.bafCodes])]
      mergeChats(keep.id, drop.id)
      db.contacts = db.contacts.filter((c) => c.id !== drop.id)
      for (const c of db.contacts) if (c.duplicate_of === drop.id || c.duplicate_of === keep.id) c.duplicate_of = null
      saveDb()
      return HttpResponse.json(contactView(keep))
    }),
  ),
)

// specific routes (/contacts/duplicates…) must match before /contacts/:id and /companies/:id
clientsHandlers.sort((a, b) => Number(String(a.info.path).endsWith('/:id')) - Number(String(b.info.path).endsWith('/:id')))
