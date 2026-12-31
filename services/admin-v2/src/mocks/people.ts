/** One card with several roles (order-service, services/people.py): a client, an employee, a supplier. */
import type { Employee } from '@/features/production/types'
import { now } from '@/lib/clock'
import { CAPABILITIES } from '@/lib/permissions'
import type { User } from '@/types'
import type { CardRole, CardRoles, ClientKind, Company, Contact, LockedField, Supplier, SupplierRow, Supply } from '@/types/clients'

import { accessOf, mayOpen, syncUser } from './access'
import { db } from './db'
import { nomState } from './nomenclatureStore'
import { officeStore } from './officeStore'
import { docRow, stockState } from './stockStore'

const ONE_ROLE = 'Потрібна хоча б одна роль'
const fullName = (e: Pick<Employee, 'name' | 'lastname'>) => `${e.name} ${e.lastname}`.trim()
export const isClient = (id: string) => !db.notClients.includes(id)
const pointOf = (c: Contact, kind: 'phone' | 'email') => c.points.find((p) => p.kind === kind)?.value ?? ''
const blank = { addresses: [], balance: 0, ordersCount: 0, ordersSum: 0, lastOrderAt: null, managerName: null, since: '', duplicateOf: null, contract: null }

// ---------------------------------------------------------------- employees

export const employeeOf = (contactId: string) => db.employees.find((e) => e.contactId === contactId)

/** the card of an employee as the section «Працівники» has them; made when there is none */
export function writeCard(e: Employee, was?: Pick<Employee, 'phone' | 'email'>) {
  let c = db.contacts.find((x) => x.id === e.contactId)
  if (!c) {
    c = { ...blank, id: `card-${e.id}`, name: '', points: [] }
    db.contacts.push(c)
    db.notClients.push(c.id)
    e.contactId = c.id
  }
  c.name = fullName(e)
  for (const kind of ['email', 'phone'] as const) {
    if (was && was[kind] === e[kind]) continue
    c.points = c.points.filter((p) => p.kind !== kind || (p.value !== e[kind] && p.value !== was?.[kind]))
    if (e[kind]) c.points.unshift({ kind, value: e[kind] })
  }
}
export function makeMissingCards() {
  for (const e of db.employees) if (!db.contacts.some((c) => c.id === e.contactId)) writeCard(e)
  for (const s of officeStore.get().suppliers) {
    const at = db.supplierCards[s.id]
    const card = at && cardsOf(at.kind).find((c) => c.id === at.clientId)
    if (card) card.name = s.name
    else {
      const id = `card-${s.id}`
      db.clientCompanies.push({ ...blank, id, name: s.name, code: null, iban: null, vat: null, tax: null, edo: false, address: null })
      db.notClients.push(id)
      db.supplierCards[s.id] = { kind: 'companies', clientId: id }
    }
  }
}
const cardsOf = (kind: ClientKind): Array<Contact | Company> => (kind === 'contacts' ? db.contacts : db.clientCompanies)

const locked = (user: User, e: Employee): LockedField[] =>
  user.role.role === 'admin' ? [] : !mayOpen(user, 'employees') ? ['name', 'phone', 'email'] : accessOf(e).enabled ? ['phone', 'email'] : []

/** after a change of the card of an employee: the same in «Працівники»; gives the reason when it cannot be */
export function writeEmployee(user: User, before: Contact, c: Contact, lastname?: string): string | null {
  const e = employeeOf(c.id)
  if (!e) return null
  const no = locked(user, e)
  if (before.name !== c.name && no.includes('name')) return 'Імʼя працівника змінює той, хто має доступ до розділу «Працівники»'
  if ((['phone', 'email'] as const).some((k) => pointOf(before, k) !== pointOf(c, k) && no.includes(k))) return 'E-mail і телефон людини, яка входить у систему, змінює адміністратор'
  if (accessOf(e).enabled && !pointOf(c, 'email')) return 'Для входу в систему потрібен e-mail'
  const last = lastname && c.name.endsWith(` ${lastname}`) ? lastname : c.name.split(' ').slice(1).join(' ')
  if (!last) return 'Вкажіть імʼя й прізвище'
  Object.assign(e, { name: c.name.slice(0, -last.length).trim(), lastname: last, phone: pointOf(c, 'phone'), email: pointOf(c, 'email') })
  syncUser(e)
  return null
}

export function dropEmployee(user: User, e: Employee): string | null {
  if (e.id === user.id) return 'Не можна прибрати роль працівника в себе'
  if (!isClient(e.contactId) && !supplierOf('contacts', e.contactId)) return ONE_ROLE
  if (db.users.some((u) => u.id === e.id) || db.staff.some((s) => s.id === e.id)) return 'Людина вже працювала в системі, на неї посилається історія. Вимкніть вхід і виберіть «Не планується»'
  db.employees = db.employees.filter((x) => x !== e)
  delete db.shifts[e.id]
  for (const norm of Object.values(db.workNorms)) delete norm.people[e.id]
  return null
}

// ---------------------------------------------------------------- suppliers

const supplierOf = (kind: ClientKind, clientId: string) => Object.keys(db.supplierCards).find((id) => db.supplierCards[id].kind === kind && db.supplierCards[id].clientId === clientId)
const receipts = (supplierId: string) => stockState.docs.filter((d) => d.receipt?.supplierId === supplierId && d.state !== 'canceled').sort((a, b) => b.at.localeCompare(a.at))
const posted = (supplierId: string) => receipts(supplierId).filter((d) => d.state === 'posted')
const itemsOf = (supplierId: string) => nomState.items.filter((i) => i.supplierId === supplierId).length

function supplierCard(user: User, id: string): Supplier {
  const docs = posted(id)
  const year = String(now().getFullYear())
  return { id, items: itemsOf(id), receipts: docs.length, lastAt: docs[0]?.at ?? null, yearSum: CAPABILITIES[user.role.role].canSeeFinance ? docs.filter((d) => d.at.startsWith(year)).reduce((s, d) => s + (docRow(d, true).amount ?? 0), 0) : null }
}

/** what the card shows besides the data of a client */
export function cardExtras(user: User, kind: ClientKind, id: string) {
  const s = supplierOf(kind, id)
  const e = kind === 'contacts' ? employeeOf(id) : undefined
  const roles: CardRole[] = [...(isClient(id) ? (['client'] as const) : []), ...(e ? (['employee'] as const) : []), ...(s ? (['supplier'] as const) : [])]
  return { roles, supplier: s ? supplierCard(user, s) : null, ...(e && { employeeId: e.id, lastname: e.lastname, locked: locked(user, e) }) }
}

/** the dictionary has the name of the card */
export function renameSupplier(kind: ClientKind, c: Contact | Company) {
  const id = supplierOf(kind, c.id)
  if (id) officeStore.set({ suppliers: officeStore.get().suppliers.map((s) => (s.id === id ? { ...s, name: c.name } : s)) })
}

export function setRoles(kind: ClientKind, c: Contact | Company, b: CardRoles, used: boolean): string | null {
  const was = supplierOf(kind, c.id)
  const client = b.client ?? isClient(c.id)
  const supplier = b.supplier ?? Boolean(was)
  if (!client && !supplier && !(kind === 'contacts' && employeeOf(c.id))) return ONE_ROLE
  if (supplier && !was) {
    if (officeStore.get().suppliers.some((s) => s.name.toLowerCase() === c.name.toLowerCase())) return 'Постачальник з такою назвою вже є'
    const id = crypto.randomUUID()
    officeStore.set({ suppliers: [...officeStore.get().suppliers, { id, name: c.name }] })
    db.supplierCards[id] = { kind, clientId: c.id }
  } else if (was && !supplier) {
    if (itemsOf(was)) return `«${c.name}» стоїть у позиціях номенклатури`
    if (receipts(was).length) return `«${c.name}» стоїть у надходженнях складу`
    officeStore.set({ suppliers: officeStore.get().suppliers.filter((s) => s.id !== was) })
    delete db.supplierCards[was]
  }
  if (!client && isClient(c.id) && used) return 'У картки є замовлення, договори або чати: роль «Клієнт» лишається'
  db.notClients = db.notClients.filter((id) => id !== c.id)
  if (!client) db.notClients.push(c.id)
  return null
}

/** everything the two records are goes to the one that stays */
export function mergeRoles(kind: ClientKind, keep: string, drop: string): string | null {
  const [mine, other] = kind === 'contacts' ? [employeeOf(keep), employeeOf(drop)] : []
  if (mine && other) return 'Обидва записи — працівники, їх не обʼєднують'
  if (other) other.contactId = keep
  if (isClient(drop)) db.notClients = db.notClients.filter((id) => id !== keep)
  const [s, old] = [supplierOf(kind, keep), supplierOf(kind, drop)]
  if (s && old) {
    for (const i of nomState.items) if (i.supplierId === old) i.supplierId = s
    for (const d of stockState.docs) if (d.receipt?.supplierId === old) d.receipt.supplierId = s
    officeStore.set({ suppliers: officeStore.get().suppliers.filter((x) => x.id !== old) })
    delete db.supplierCards[old]
  } else if (old) db.supplierCards[old] = { kind, clientId: keep }
  return null
}

export function supplierRows(q: string): SupplierRow[] {
  makeMissingCards()
  const text = q.trim().toLowerCase()
  return officeStore.get().suppliers.flatMap((s) => {
    const { kind, clientId } = db.supplierCards[s.id]
    const c = cardsOf(kind).find((x) => x.id === clientId)!
    const links = db.members.filter((m) => m.companyId === clientId && !m.until).sort((a, b) => Number(b.isMainContact ?? false) - Number(a.isMainContact ?? false))
    const phone = 'points' in c ? pointOf(c, 'phone') || null : (c.phone ?? null)
    if (text && !`${c.name} ${phone ?? ''}`.toLowerCase().includes(text)) return []
    return [{ id: s.id, kind, clientId, name: c.name, isClient: isClient(c.id), phone, mainContact: db.contacts.find((x) => x.id === links[0]?.contactId)?.name ?? null, items: itemsOf(s.id), lastAt: posted(s.id)[0]?.at ?? null }]
  })
}

export function suppliesOf(user: User, kind: ClientKind, clientId: string): Supply[] {
  const id = supplierOf(kind, clientId)
  if (!id) return []
  const money = CAPABILITIES[user.role.role].canSeeFinance
  return receipts(id).map((d) => ({ id: d.id, number: d.number, at: d.at, state: d.state, invoiceNo: d.receipt!.invoiceNo, summary: docRow(d, money).summary, amount: docRow(d, money).amount }))
}
