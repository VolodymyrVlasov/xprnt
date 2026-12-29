/**
 * Rules of «Зведені замовлення» over the mock data, without HTTP: who may join, the invoice, payments and what
 * they close. order-service will own this logic; the tests describe it.
 */
import { format } from 'date-fns'

import { allocate, autoTitle, cents, joinBlock, mergedState, ruleEnd, ruleMet } from '@/features/merged/model'
import type { MergedCandidate, MergedChannel, MergedInvoice, MergedOrder, MergedPayer, MergedPayMethod, MergedRow, MergedRule, MergedView, OrderMergedInfo, SuperOrder } from '@/features/merged/types'
import { formatMoney } from '@/lib/format'
import type { Order, PaymentMethod } from '@/types'
import type { Company, CompanyMember, Contact, Contract } from '@/types/clients'

import { keyedOn } from './settingsStore'

export interface MergedDb {
  orders: Order[]
  superOrders: SuperOrder[]
  /** last number given out: numbers of disbanded documents are not used again */
  superOrderNo: number
  clientCompanies: Company[]
  contacts: Contact[]
  members: CompanyMember[]
}

export type Result<T> = { ok: true; value: T } | { ok: false; status: number; detail: string }
const ok = <T>(value: T): Result<T> => ({ ok: true, value })
const fail = (status: number, detail: string): Result<never> => ({ ok: false, status, detail })

const SYSTEM = 'Система'
const EXCLUDED = ['canceled', 'returned']
const sumOf = (o: Order) => Number(o.total_price)

export function find(db: MergedDb, number: string) {
  return db.superOrders.find((s) => s.number === number)
}

const ordersOf = (db: MergedDb, s: SuperOrder) => db.orders.filter((o) => o.super_order_id === s.number).sort((a, b) => b.created_at.localeCompare(a.created_at))

const realContract = (c: Contract | null | undefined) => (c && c.type !== 'offer' ? c : null)

/** the payer works under a contract: only then an order may be paid later or in parts */
export function onContract(db: MergedDb, payerId: string) {
  const contract = payerOf(db, payerId)?.contract
  return Boolean(contract) && contract?.pay?.kind !== 'prepay'
}

export function payerOf(db: MergedDb, id: string) {
  const company = db.clientCompanies.find((c) => c.id === id)
  const link = company && (db.members.find((m) => m.company_id === id && m.is_main) ?? db.members.find((m) => m.company_id === id))
  const contact = db.contacts.find((c) => c.id === (company ? link?.contact_id : id))
  const contract = realContract(company ? company.contract : contact?.contract)
  return company || contact ? { id, name: (company ?? contact)!.name, company, contact, contract, rule: contract?.billing ?? ({ kind: 'manual' } as MergedRule) } : null
}

/** Money of the document: what the orders cost, what was paid before or besides it, what is left. */
function money(db: MergedDb, s: SuperOrder) {
  const all = ordersOf(db, s)
  const counted = all.filter((o) => !EXCLUDED.includes(o.status))
  const own = counted.filter((o) => o.payment_status === 'paid' && !s.covered.includes(o.id))
  const toPay = counted.filter((o) => !own.includes(o))
  const add = (os: Order[]) => cents(os.reduce((n, o) => n + sumOf(o), 0))
  const paid = cents(s.payments.reduce((n, p) => n + p.amount, 0))
  const total = add(counted)
  const billed = add(toPay)
  return { all, counted, own, toPay, total, billed, paid, received: cents(add(own) + paid), due: Math.max(0, cents(billed - paid)) }
}

const asLines = (os: Order[]) => os.map((o) => ({ id: o.id, number: o.number, createdAt: o.created_at, sum: sumOf(o) }))

export function rowOf(db: MergedDb, s: SuperOrder, at: Date): MergedRow {
  const m = money(db, s)
  const from = m.all.at(-1)?.created_at ?? null
  const to = m.all[0]?.created_at ?? null
  const state = mergedState({ invoiced: s.invoice !== null, due: m.due, paid: m.paid })
  return {
    number: s.number,
    createdAt: s.createdAt,
    payerId: s.payerId,
    payerName: s.payerName,
    contactName: payerOf(db, s.payerId)?.contact?.name ?? null,
    title: s.title ?? autoTitle(s.payerName, from, to),
    managerName: s.managerName,
    from,
    to,
    ordersCount: m.all.length,
    orderNumbers: m.counted.map((o) => o.number).reverse(),
    total: m.total,
    received: m.received,
    due: m.due,
    state,
    rule: s.rule,
    ruleEndsAt: ruleEnd(s.rule, s.createdAt)?.toISOString() ?? null,
    ready: state === 'open' && ruleMet(s.rule, s.createdAt, m.billed, at),
    overdue: (state === 'invoiced' || state === 'partial') && s.invoice!.dueDate < format(at, 'yyyy-MM-dd'),
    invoice: s.invoice,
  }
}

export function viewOf(db: MergedDb, s: SuperOrder, at: Date): MergedView {
  const m = money(db, s)
  const parts = new Map(allocate(asLines(m.toPay), m.paid).map((x) => [x.order.id, x.amount]))
  const payer = payerOf(db, s.payerId)
  const point = (kind: string) => payer?.contact?.points.find((p) => p.kind === kind)?.value
  const email = payer?.company?.email || point('email')
  const telegram = point('telegram')
  const orders: MergedOrder[] = m.all.map((o) => ({
    id: o.id,
    number: o.number,
    createdAt: o.created_at,
    contactName: o.contact_name === 'приватна особа' ? o.customer_name : o.contact_name,
    status: o.status,
    deadline: o.finish_at,
    sum: sumOf(o),
    paid: o.payment_status === 'paid',
    paidAmount: m.own.includes(o) ? sumOf(o) : (parts.get(o.id) ?? 0),
    excluded: EXCLUDED.includes(o.status),
  }))
  return {
    ...rowOf(db, s, at),
    orders,
    payments: [...s.payments].reverse(),
    contract: payer?.contract?.number ?? null,
    contractId: payer?.contract?.id ?? null,
    sellerId: payer?.contract?.sellerId ?? null,
    payDays: payer?.contract?.billing ? (payer.contract.pay?.days ?? null) : null,
    changedTo: s.invoice && s.invoice.amount !== m.billed ? m.billed : null,
    channels: [
      ...(email ? [{ id: 'email' as const, address: email }] : []),
      ...(keyedOn('edo') && payer?.company?.edo && payer.company.code ? [{ id: 'edo' as const, address: payer.company.code }] : []),
      ...(telegram ? [{ id: 'telegram' as const, address: telegram }] : []),
    ],
  }
}

export function infoFor(db: MergedDb, o: Order, at: Date): OrderMergedInfo | null {
  const s = o.super_order_id ? find(db, o.super_order_id) : undefined
  if (!s) return null
  const v = viewOf(db, s, at)
  return {
    number: v.number,
    state: v.state,
    payerName: v.payerName,
    from: v.from,
    to: v.to,
    ordersCount: v.ordersCount,
    total: v.total,
    rule: v.rule,
    ruleEndsAt: v.ruleEndsAt,
    invoice: v.invoice,
    paidAmount: v.orders.find((x) => x.id === o.id)?.paidAmount ?? 0,
    ownPayment: o.payment_status === 'paid' && !s.covered.includes(o.id),
  }
}

/** the money of this order comes through its document, so nobody marks it paid by hand */
export const paidThroughMerged = (db: MergedDb, o: Order) => Boolean(o.super_order_id && find(db, o.super_order_id)) && o.payment_status !== 'paid'

// ---------------------------------------------------------------- composition

function joinProblem(o: Order): string | null {
  const reason = joinBlock(o)
  return reason && `${o.number}: ${reason}`
}

/** unpaid orders of the payer that may join, newest first */
export function candidates(db: MergedDb, payerId: string): MergedCandidate[] {
  return db.orders
    .filter((o) => o.customer_id === payerId && o.payment_status !== 'paid' && sumOf(o) > 0 && !joinProblem(o))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((o) => ({ id: o.id, number: o.number, createdAt: o.created_at, status: o.status, sum: sumOf(o) }))
}

/** payers for the picker: those with unpaid orders first */
export function payers(db: MergedDb, q: string, ids?: string[]): MergedPayer[] {
  const need = q.trim().toLowerCase()
  const known = ids ?? [...db.clientCompanies.filter((c) => !c.archived), ...db.contacts.filter((c) => !c.archived)].filter((c) => c.name.toLowerCase().includes(need)).map((c) => c.id)
  return known
    .flatMap((id) => {
      const p = payerOf(db, id)
      if (!p) return []
      const open = candidates(db, id)
      return [{ id, name: p.name, contactName: p.company ? (p.contact?.name ?? null) : null, contract: p.contract?.number ?? null, rule: p.rule, unpaidCount: open.length, unpaidSum: cents(open.reduce((n, o) => n + o.sum, 0)) }]
    })
    .sort((a, b) => b.unpaidCount - a.unpaidCount || a.name.localeCompare(b.name, 'uk'))
}

const nextNumber = (prefix: string, used: string[], start: number) => `${prefix}${String(Math.max(start, ...used.map((n) => Number(n.replace(/\D/g, '')))) + 1).padStart(5, '0')}`

function event(s: SuperOrder, at: Date, author: string, text: string, sub?: string) {
  s.history.push({ id: `${s.number}-${s.history.length + 1}`, at: at.toISOString(), author, text, sub })
}

export interface NewSuperOrder {
  payerId: string
  title: string | null
  managerName: string
  rule?: MergedRule
  orderIds: string[]
}

export function create(db: MergedDb, b: NewSuperOrder, at: Date, author: string, note?: string): Result<SuperOrder> {
  const payer = payerOf(db, b.payerId)
  if (!payer) return fail(422, 'Виберіть платника')
  if (b.rule?.kind === 'sum' && !(b.rule.amount > 0)) return fail(422, 'Вкажіть суму для рахунку')
  const orders = b.orderIds.map((id) => db.orders.find((o) => o.id === id))
  if (orders.some((o) => !o)) return fail(404, 'Замовлення не знайдено')
  if (!orders.length && !payer.contract) return fail(422, 'Виберіть хоча б одне замовлення')
  const problem = orders.map((o) => joinProblem(o!)).find(Boolean)
  if (problem) return fail(409, problem)
  const s: SuperOrder = {
    number: `ЗВ-${String(++db.superOrderNo).padStart(4, '0')}`,
    createdAt: at.toISOString(),
    payerId: payer.id,
    payerName: payer.name,
    title: b.title?.trim() || null,
    managerName: b.managerName,
    rule: b.rule ?? payer.rule,
    invoice: null,
    payments: [],
    covered: [],
    history: [],
  }
  db.superOrders.unshift(s)
  for (const o of orders) o!.super_order_id = s.number
  event(s, at, author, note ?? 'Зведене створено', orders.length ? `Замовлення: ${orders.map((o) => o!.number).join(', ')}` : undefined)
  return ok(s)
}

const openOnly = (s: SuperOrder) => (s.invoice ? fail(409, `${s.number} має рахунок ${s.invoice.number}: спершу скасуйте його`) : null)

export function addOrders(db: MergedDb, s: SuperOrder, ids: string[], at: Date, author: string, note = ''): Result<SuperOrder> {
  const closed = openOnly(s)
  if (closed) return closed
  const orders = db.orders.filter((o) => ids.includes(o.id))
  if (!orders.length) return fail(422, 'Виберіть хоча б одне замовлення')
  const problem = orders.map(joinProblem).find(Boolean)
  if (problem) return fail(409, problem)
  for (const o of orders) o.super_order_id = s.number
  event(s, at, author, `Додано ${orders.map((o) => o.number).join(', ')}${note}`)
  return ok(s)
}

/** Without its last order the document disappears: `value` is null then. */
export function removeOrder(db: MergedDb, s: SuperOrder, orderId: string, at: Date, author: string): Result<SuperOrder | null> {
  const closed = openOnly(s)
  if (closed) return closed
  const o = db.orders.find((x) => x.id === orderId && x.super_order_id === s.number)
  if (!o) return fail(404, 'Замовлення немає у зведеному')
  o.super_order_id = null
  if (!db.orders.some((x) => x.super_order_id === s.number)) {
    db.superOrders = db.superOrders.filter((x) => x !== s)
    return ok(null)
  }
  event(s, at, author, `Прибрано ${o.number}`)
  return ok(s)
}

export function disband(db: MergedDb, s: SuperOrder): Result<null> {
  const closed = openOnly(s)
  if (closed) return closed
  for (const o of db.orders) if (o.super_order_id === s.number) o.super_order_id = null
  db.superOrders = db.superOrders.filter((x) => x !== s)
  return ok(null)
}

/**
 * Orders of a payer with a contract are collected by themselves: into the newest open document of the payer,
 * or into a new one with the condition of the contract. Returns the document the order joined.
 */
export function autoCollect(db: MergedDb, o: Order, at: Date): SuperOrder | null {
  const payer = payerOf(db, o.customer_id)
  // the other terms are paid order by order
  if (!payer?.contract?.billing || o.payment_status === 'paid' || sumOf(o) <= 0 || joinProblem(o)) return null
  const note = ` · за договором ${payer.contract.number}`
  const open = db.superOrders.filter((s) => s.payerId === payer.id && !s.invoice).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  const r = open ? addOrders(db, open, [o.id], at, SYSTEM, note) : create(db, { payerId: payer.id, title: null, managerName: o.manager_name ?? '—', orderIds: [o.id] }, at, SYSTEM, `Створено${note}`)
  return r.ok ? r.value : null
}

export function patch(s: SuperOrder, b: Partial<{ title: string | null; managerName: string; rule: MergedRule }>, at: Date, author: string): Result<SuperOrder> {
  if (b.rule && s.invoice) return fail(409, 'Рахунок уже виставлено: умова не змінюється')
  if (b.rule?.kind === 'sum' && !(b.rule.amount > 0)) return fail(422, 'Вкажіть суму для рахунку')
  if (b.title !== undefined) s.title = b.title?.trim() || null
  if (b.managerName) s.managerName = b.managerName
  if (b.rule) s.rule = b.rule
  event(s, at, author, 'Змінено реквізити')
  return ok(s)
}

// ---------------------------------------------------------------- invoice and payments

const CHANNEL: Record<MergedChannel, string> = { email: 'Email', edo: 'Вчасно.ЕДО', telegram: 'Telegram' }
const channelsText = (c: MergedChannel[]) => (c.length ? `Надіслано: ${c.map((x) => CHANNEL[x]).join(', ')}` : undefined)

export function issueInvoice(db: MergedDb, s: SuperOrder, b: Pick<MergedInvoice, 'companyId' | 'companyName' | 'date' | 'dueDate' | 'channels'>, at: Date, author: string): Result<SuperOrder> {
  if (s.invoice) return fail(409, `Рахунок ${s.invoice.number} уже виставлено`)
  const { billed } = money(db, s)
  if (billed <= 0) return fail(409, 'Немає суми до сплати')
  if (b.dueDate < b.date) return fail(422, '«Сплатити до» раніше за дату рахунку')
  const number = nextNumber('РФ-', db.superOrders.flatMap((x) => (x.invoice ? [x.invoice.number] : [])), 200)
  s.invoice = { ...b, number, amount: billed, sentAt: b.channels.length ? at.toISOString() : null }
  event(s, at, author, `Виставлено рахунок ${number} · ${formatMoney(billed)}`, channelsText(b.channels))
  return ok(s)
}

/** the orders changed after the invoice: same number, the new sum */
export function refreshInvoice(db: MergedDb, s: SuperOrder, at: Date, author: string): Result<SuperOrder> {
  if (!s.invoice) return fail(409, 'Рахунок ще не виставлено')
  const { billed, paid } = money(db, s)
  if (billed < paid) return fail(409, 'Сума замовлень менша за отриману: оформіть повернення')
  const old = s.invoice.amount
  s.invoice.amount = billed
  event(s, at, author, `Оновлено рахунок ${s.invoice.number}`, `${formatMoney(old)} → ${formatMoney(billed)}`)
  return ok(s)
}

export function sendInvoice(s: SuperOrder, at: Date, author: string): Result<SuperOrder> {
  if (!s.invoice) return fail(409, 'Рахунок ще не виставлено')
  if (!s.invoice.channels.length) return fail(409, 'Немає каналу для надсилання')
  s.invoice.sentAt = at.toISOString()
  event(s, at, author, `Рахунок ${s.invoice.number} надіслано ще раз`, channelsText(s.invoice.channels))
  return ok(s)
}

export function cancelInvoice(s: SuperOrder, at: Date, author: string): Result<SuperOrder> {
  if (!s.invoice) return fail(409, 'Рахунок ще не виставлено')
  if (s.payments.length) return fail(409, 'Є надходження: рахунок не скасувати')
  event(s, at, author, `Скасовано рахунок ${s.invoice.number}`)
  s.invoice = null
  return ok(s)
}

const ORDER_METHOD: Record<MergedPayMethod, PaymentMethod> = { bank: 'bank', cash: 'cash', card: 'card' }

/** A payment may be partial. Fully covered orders become paid, «Очікує» moves to «Оплачено»; other states stay. */
export function addPayment(db: MergedDb, s: SuperOrder, b: { method: MergedPayMethod; amount: number; at: Date; /** given by «Банк», one numbering for all */ number?: string }, at: Date, author: string): Result<{ superOrder: SuperOrder; closed: Order[] }> {
  if (!s.invoice) return fail(409, 'Спершу виставте рахунок')
  const m = money(db, s)
  if (!(b.amount > 0)) return fail(422, 'Вкажіть суму')
  if (b.amount > m.due) return fail(422, `До сплати лишилось ${formatMoney(m.due)}`)
  const number = b.number ?? nextNumber(b.method === 'bank' ? 'НР-' : 'ПК-', db.superOrders.flatMap((x) => x.payments.map((p) => p.number)), 740)
  s.payments.push({ id: `${s.number}-p${s.payments.length + 1}`, number, method: b.method, at: b.at.toISOString(), amount: cents(b.amount) })
  const parts = allocate(asLines(m.toPay), cents(m.paid + b.amount))
  const closed = parts.filter((p) => p.full && !s.covered.includes(p.order.id)).map((p) => db.orders.find((o) => o.id === p.order.id)!)
  for (const o of closed) {
    s.covered.push(o.id)
    o.payment_status = 'paid'
    o.payment_method = ORDER_METHOD[b.method]
    if (o.status === 'pending') o.status = 'paid'
  }
  event(s, at, author, `Надходження ${number} · ${formatMoney(b.amount)}`, closed.length ? `Закрито ${closed.map((o) => o.number).join(', ')}` : undefined)
  return ok({ superOrder: s, closed })
}
