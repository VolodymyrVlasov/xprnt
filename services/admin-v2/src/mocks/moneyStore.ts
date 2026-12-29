/**
 * Rules of «Каса і Банк» over the mock data, without HTTP: payments, receipts, shifts, statements. The system and
 * a person go through the same functions, so a manual action can never make a second payment or a second receipt.
 * order-service will own this logic; the tests describe it.
 */
import { otherIncome, shortName, takes } from '@/features/companies/model'
import type { OwnCompany } from '@/features/companies/types'
import { cents } from '@/features/merged/model'
import type { SuperOrder } from '@/features/merged/types'
import { feeIn, madeState, materialsMax, needsReceipt, numbersIn, operationLeft, PAID_BY, piecesSum, registerKey, returnParts, returnSum, splitSum, SYSTEM, WAY_LABEL, WAYS } from '@/features/money/model'
import type { AcquiringId, Allocation, BankAccount, BankOperation, CompanyService, Connection, Hint, MoneyData, OrderMoney, OrderReturn, Payment, Payout, PayWay, Posting, Receipt, ReceiptKind, ReturnedLine, ServiceError, ServiceId, Shift, ShiftTotals, Target, Till } from '@/features/money/types'
import { formatInt, formatMoney } from '@/lib/format'
import { stageIndex } from '@/lib/status'
import type { Order } from '@/types'
import type { DocItem, OrderEvent } from '@/types/orderDoc'

import { addPayment as payMerged, find as findMerged, type MergedDb, onContract, type Result, rowOf } from './mergedStore'
import { switchedOff } from './settingsStore'

export interface MoneyDb extends MergedDb {
  money: MoneyData
  ownCompanies: OwnCompany[]
  history: Array<OrderEvent & { order_id: string }>
}

const ok = <T>(value: T): Result<T> => ({ ok: true, value })
const fail = (status: number, detail: string): Result<never> => ({ ok: false, status, detail })
const sum = (xs: number[]) => cents(xs.reduce((n, x) => n + x, 0))
const lastNumber = (numbers: string[]) => Math.max(0, ...numbers.map((n) => Number(n.replace(/\D/g, ''))))

/** `system` posts by itself, a person posts by hand */
export interface Actor {
  name: string
  manual: boolean
}
export const system: Actor = { name: SYSTEM, manual: false }
const posting = (who: Actor, at: Date, reason?: string): Posting => ({ author: who.name, manual: who.manual, at: at.toISOString(), ...(reason?.trim() ? { reason: reason.trim() } : {}) })

export const companyName = (db: MoneyDb, id: string) => {
  const c = db.ownCompanies.find((x) => x.id === id)
  return c ? shortName(c) : '—'
}
const OFF: Connection = { state: 'off', keyEnd: '', name: '', test: false, account: null, from: null, error: null }
export const connection = (db: MoneyDb, companyId: string, service: CompanyService): Connection => db.money.settings.connections[companyId]?.[service] ?? OFF
export const register = (db: MoneyDb, t: Till): Connection => db.money.settings.registers[registerKey(t)] ?? OFF
/** the register of the branch that hands the order over */
export const tillOf = (o: Order): Till => ({ companyId: o.company_id, branchId: o.branch_id })
/** connections of a service over all companies and branches */
export const linksOf = (db: MoneyDb, s: ServiceId): Connection[] => (s === 'prro' ? Object.values(db.money.settings.registers) : Object.values(db.money.settings.connections).flatMap((c) => c[s] ?? [])).filter((c) => c.state !== 'off')
/** the module of this way of payment is on (Модулі); cash and a transfer need none */
export const wayOn = (db: MoneyDb, m: PayWay) => (m === 'card' ? !switchedOff('terminal') : m === 'liqpay' || m === 'monopay' ? !switchedOff(m) && linksOf(db, m).length > 0 : true)
const inTill = (t: Till) => (x: Till) => x.companyId === t.companyId && x.branchId === t.branchId

function log(db: MoneyDb, o: Order, who: Actor, at: Date, group: OrderEvent['group'], text: string, more?: Partial<OrderEvent>) {
  db.history.push({ id: crypto.randomUUID(), order_id: o.id, at: at.toISOString(), author: who.name, group, text, ...more })
}

export const canTake = (db: MoneyDb, companyId: string, m: PayWay) => {
  const c = db.ownCompanies.find((x) => x.id === companyId)
  return !c || takes(c, m)
}

/** money received in the year without what was returned: the limit of the tax group is counted from it */
export function incomeOf(db: MoneyDb, c: OwnCompany, year: number): number {
  const inYear = (iso: string) => new Date(iso).getFullYear() === year
  const own = db.money.payments.filter((p) => p.companyId === c.id && !p.canceled)
  return sum([
    otherIncome(c, year),
    ...own.filter((p) => inYear(p.at)).map((p) => p.amount),
    ...own.flatMap((p) => p.refunds.filter((r) => inYear(r.posting.at)).map((r) => -r.amount)),
    // BAF money itself is typed in as income outside the system
    ...db.orders.filter((o) => o.company_id === c.id).flatMap((o) => (o.baf?.refunds ?? []).filter((r) => inYear(r.posting.at)).map((r) => -r.amount)),
    ...db.superOrders.filter((s) => s.invoice?.companyId === c.id).flatMap((s) => s.payments.filter((p) => inYear(p.at)).map((p) => p.amount)),
  ])
}

// ---------------------------------------------------------------- money of an order

export const paymentsOf = (db: MoneyDb, orderId: string) => db.money.payments.filter((p) => p.orderId === orderId).sort((a, b) => a.at.localeCompare(b.at))
export const receiptsOf = (db: MoneyDb, orderId: string) => db.money.receipts.filter((r) => r.orderId === orderId).sort((a, b) => a.at.localeCompare(b.at))

/** money of the order that came before the import; what is given back is posted here */
const bafMoney = (o: Order) => (o.baf?.paid ? { number: o.baf.number, paid: o.baf.paid, refunded: sum((o.baf.refunds ?? []).map((r) => r.amount)), method: o.baf.method ?? o.payment_method ?? ('cash' as const) } : null)

export function moneyOf(db: MoneyDb, o: Order): OrderMoney {
  const baf = bafMoney(o)
  const payments = paymentsOf(db, o.id)
  const receipts = receiptsOf(db, o.id)
  const live = payments.filter((p) => !p.canceled)
  const total = Number(o.total_price)
  // closed by a payment of its super-order: the money is there, not here
  const merged = Boolean(o.super_order_id && findMerged(db, o.super_order_id)?.covered.includes(o.id))
  const net = (ps: Payment[]) => sum(ps.map((p) => p.amount - sum(p.refunds.map((r) => r.amount))))
  const received = merged ? total : sum([baf?.paid ?? 0, ...live.map((p) => p.amount)])
  const needs = (merged && o.payment_method !== 'bank' ? total : 0) + net(live.filter((p) => needsReceipt(p.method)))
  // a return of BAF money has its sale in the old register
  const issued = receipts.filter((r) => r.state === 'done' && !r.baf)
  const fiscalized = sum(issued.map((r) => (r.kind === 'return' ? -r.amount : r.amount)))
  return {
    orderId: o.id,
    number: o.number,
    client: o.customer_name,
    companyId: o.company_id,
    companyName: companyName(db, o.company_id),
    method: o.payment_method,
    ways: WAYS.filter((m) => canTake(db, o.company_id, m) && wayOn(db, m)),
    onContract: onContract(db, o.customer_id),
    total,
    received,
    refunded: sum([baf?.refunded ?? 0, ...live.flatMap((p) => p.refunds.map((r) => r.amount))]),
    due: Math.max(0, cents(total - received)),
    fiscalized,
    missing: Math.max(0, cents(needs - fiscalized)),
    payments,
    receipts,
    baf,
  }
}

/** payment state and stage of the order follow from the money */
function refresh(db: MoneyDb, o: Order, who: Actor, at: Date) {
  const m = moneyOf(db, o)
  const from = o.status
  if (m.received > 0 && m.refunded >= m.received) o.payment_status = 'refunded'
  else if (m.due <= 0) {
    o.payment_status = 'paid'
    if (stageIndex(o.status) < stageIndex('paid') && !['canceled', 'returned'].includes(o.status)) o.status = 'paid'
  } else {
    o.payment_status = 'pending'
    // a canceled posting takes back only what went into work by itself; production started by a person is not stopped
    if (o.status === 'paid' || (o.status === 'execution' && o.auto_started)) {
      o.status = 'pending'
      delete o.auto_started
    }
  }
  if (from !== o.status) log(db, o, who, at, 'status', 'Стан змінено', { from, to: o.status })
}

// ---------------------------------------------------------------- payments

export const nextPaymentNo = (db: MoneyDb) =>
  `НР-${String(Math.max(740, lastNumber([...db.money.payments.map((p) => p.number), ...db.superOrders.flatMap((s) => s.payments.filter((p) => p.number.startsWith('НР')).map((p) => p.number))])) + 1).padStart(5, '0')}`
const nextRefundNo = (db: MoneyDb) => `ПП-${String(lastNumber([...db.money.payments.flatMap((p) => p.refunds), ...db.orders.flatMap((o) => o.baf?.refunds ?? [])].map((r) => r.number)) + 1).padStart(5, '0')}`

export interface NewPayment {
  key?: string
  method: PayWay
  amount: number
  at?: Date
  externalId?: string | null
  operationId?: string | null
  reason?: string
  /** a stage was set by hand: nobody has asked for the number of the transaction */
  byStage?: boolean
}

export function addPayment(db: MoneyDb, o: Order, b: NewPayment, at: Date, who: Actor): Result<Payment> {
  const same = b.key && db.money.payments.find((p) => p.key === b.key)
  if (same) return ok(same)
  const externalId = b.externalId?.trim() || null
  if (o.super_order_id && findMerged(db, o.super_order_id)) return fail(409, `Замовлення оплачується через ${o.super_order_id}`)
  if (['canceled', 'returned'].includes(o.status)) return fail(409, 'Замовлення скасовано')
  if (!(b.amount > 0)) return fail(422, 'Вкажіть суму')
  if (b.at && b.at > at) return fail(422, 'Дата оплати ще не настала')
  if (who.manual && (b.method === 'liqpay' || b.method === 'monopay') && !externalId && !b.byStage) return fail(422, 'Вкажіть номер транзакції')
  const posted = externalId && b.method !== 'bank' && db.money.payments.find((p) => !p.canceled && p.method === b.method && p.externalId === externalId)
  if (posted) return fail(409, `Транзакцію ${externalId} вже проведено: ${posted.number}, ${db.orders.find((x) => x.id === posted.orderId)?.number ?? ''}`)
  const { due } = moneyOf(db, o)
  if (due <= 0) return fail(409, 'Замовлення вже оплачено')
  if (b.amount > due) return fail(422, `До сплати лишилось ${formatMoney(due)}`)
  if (!canTake(db, o.company_id, b.method)) return fail(409, `${companyName(db, o.company_id)} приймає лише оплату на рахунок`)
  // money that has come to the account is a fact and may be short; what a person takes is the whole sum
  if (who.manual && !b.operationId && b.amount < due && !onContract(db, o.customer_id)) return fail(422, `Без договору лише повна оплата: ${formatMoney(due)}`)
  const p: Payment = { id: crypto.randomUUID(), key: b.key, number: nextPaymentNo(db), orderId: o.id, companyId: o.company_id, method: b.method, amount: cents(b.amount), at: (b.at ?? at).toISOString(), externalId, operationId: b.operationId ?? null, posting: posting(who, at, b.reason), canceled: null, refunds: [] }
  db.money.payments.push(p)
  o.payment_method = b.method
  log(db, o, who, at, 'payment', `${who.manual ? 'Оплату проведено вручну' : 'Оплату зараховано'} · ${p.number} · ${WAY_LABEL[p.method]} · ${formatMoney(p.amount)}${p.posting.reason ? ` · ${p.posting.reason}` : ''}`)
  refresh(db, o, who, at)
  return ok(p)
}

export function cancelPayment(db: MoneyDb, p: Payment, reason: string, at: Date, who: Actor, fromBank = false): Result<Payment> {
  const o = db.orders.find((x) => x.id === p.orderId)!
  if (p.canceled) return fail(409, 'Оплату вже скасовано')
  if (!reason.trim()) return fail(422, 'Вкажіть причину')
  if (!fromBank && p.operationId) return fail(409, 'Оплата є у виписці: скасуйте рознесення в «Банку»')
  if (!fromBank && (!p.posting.manual || p.confirmedAt)) return fail(409, 'Оплату підтвердив сервіс: оформіть повернення')
  if (p.refunds.length) return fail(409, 'За цією оплатою вже є повернення')
  const m = moneyOf(db, o)
  // a receipt without the money behind it is a mistake in the tax office
  if (needsReceipt(p.method) && m.fiscalized > cents(m.fiscalized + m.missing - p.amount)) return fail(409, 'На цю оплату є чек: спершу проведіть чек повернення')
  p.canceled = posting(who, at, reason)
  // an unissued receipt of this payment is not needed any more
  if (needsReceipt(p.method)) db.money.receipts = db.money.receipts.filter((r) => !(r.orderId === o.id && r.kind === 'sale' && r.state === 'error'))
  log(db, o, who, at, 'payment', `Скасовано ${p.number} · ${formatMoney(p.amount)} · ${reason.trim()}`)
  refresh(db, o, who, at)
  return ok(p)
}

/**
 * Notification of LiqPay or monopay, also asked for by «Перевірити оплату». It may come twice, late, or after a
 * person has posted the same payment: then the payment is confirmed, not repeated.
 */
export function gatewayPaid(db: MoneyDb, e: { orderId: string; method: 'liqpay' | 'monopay'; externalId: string; amount: number; at: string }, at: Date): Result<{ payment: Payment; repeated: boolean }> {
  const o = db.orders.find((x) => x.id === e.orderId)
  if (!o) return fail(404, 'Замовлення не знайдено')
  const live = paymentsOf(db, o.id).filter((p) => !p.canceled && p.method === e.method)
  const known = live.find((p) => p.externalId === e.externalId) ?? live.find((p) => p.posting.manual && !p.confirmedAt && p.amount === e.amount)
  if (known) {
    known.externalId = e.externalId
    known.confirmedAt ??= at.toISOString()
    return ok({ payment: known, repeated: true })
  }
  const r = addPayment(db, o, { method: e.method, amount: e.amount, at: new Date(e.at), externalId: e.externalId }, at, system)
  if (!r.ok) return r
  const { receiptAfterLiqpay, receiptAfterMonopay } = db.money.settings.rules
  if (!switchedOff('kasa') && (e.method === 'liqpay' ? receiptAfterLiqpay : receiptAfterMonopay)) issueSale(db, o, { method: e.method, amount: e.amount }, at, system)
  return ok({ payment: r.value, repeated: false })
}

/** asks the service about the order; null — it knows nothing about a payment */
export function checkGateway(db: MoneyDb, o: Order, at: Date): Result<Payment | null> {
  const e = db.money.gateway.find((g) => g.orderId === o.id)
  if (!e) return ok(null)
  const r = gatewayPaid(db, e, at)
  if (!r.ok) return r
  db.money.gateway = db.money.gateway.filter((g) => g !== e)
  return ok(r.value.payment)
}

/** «Оплачено» set by a stage of the order: the rest of the sum becomes a payment, so the money is never without a document */
export function payByStatus(db: MoneyDb, o: Order, at: Date, who: Actor) {
  if (o.payment_status === 'paid') return
  const { due } = moneyOf(db, o)
  if (due > 0 && !o.super_order_id) addPayment(db, o, { method: o.payment_method ?? 'cash', amount: due, byStage: true, reason: 'Стан «Оплачено» вибрано вручну' }, at, who)
  o.payment_status = 'paid'
}

// ---------------------------------------------------------------- shifts

export const openShift = (db: MoneyDb, t: Till) => db.money.shifts.filter(inTill(t)).find((s) => !s.closed)

/** the first receipt of the day opens the shift */
function shiftFor(db: MoneyDb, t: Till, at: Date): Shift {
  const open = openShift(db, t)
  if (open) return open
  const s: Shift = { id: crypto.randomUUID(), companyId: t.companyId, branchId: t.branchId, number: Math.max(0, ...db.money.shifts.filter(inTill(t)).map((x) => x.number)) + 1, openedAt: at.toISOString(), closed: null }
  db.money.shifts.push(s)
  return s
}

const drawerSign = (r: Receipt) => (r.kind === 'cashOut' || r.kind === 'return' ? -1 : 1)
const issuedCash = (r: Receipt) => r.state === 'done' && (r.method === 'cash' || r.kind === 'cashIn' || r.kind === 'cashOut')
const drawer = (rs: Receipt[]) => sum(rs.filter(issuedCash).map((r) => drawerSign(r) * r.amount))

export const drawerOf = (db: MoneyDb, t: Till) => drawer(db.money.receipts.filter(inTill(t)))

export function shiftTotals(db: MoneyDb, s: Shift): ShiftTotals {
  const own = db.money.receipts.filter((r) => r.shiftId === s.id && r.state === 'done')
  const of = (f: (r: Receipt) => boolean) => sum(own.filter(f).map((r) => r.amount))
  const end = s.closed?.at ?? '9'
  const failed = s.closed ? [] : db.money.receipts.filter(inTill(s)).filter((r) => r.state === 'error')
  return {
    count: own.filter((r) => r.kind === 'sale' || r.kind === 'return').length,
    cashIn: of((r) => r.kind === 'cashIn'),
    cashOut: of((r) => r.kind === 'cashOut'),
    cash: of((r) => r.kind === 'sale' && r.method === 'cash'),
    card: of((r) => r.kind === 'sale' && r.method !== 'cash'),
    returned: of((r) => r.kind === 'return'),
    // the money stays in the drawer when a shift is closed
    drawer: drawer(db.money.receipts.filter(inTill(s)).filter((r) => r.at <= end)),
    failed: failed.length,
    failedSum: sum(failed.map((r) => r.amount)),
  }
}

export function closeShift(db: MoneyDb, t: Till, at: Date, who: Actor): Result<Shift> {
  const s = openShift(db, t)
  if (!s) return fail(409, 'Зміну вже закрито')
  const down = registerProblem(db, t)
  if (down) return fail(409, `Каса недоступна: ${down.text}`)
  s.closed = posting(who, at)
  return ok(s)
}

// ---------------------------------------------------------------- receipts

function registerProblem(db: MoneyDb, t: Till): ServiceError | null {
  if (switchedOff('kasa')) return { code: null, text: 'Вчасно.Касу вимкнено' }
  const c = register(db, t)
  if (c.state === 'off') return { code: null, text: 'Касу компанії не підключено' }
  return c.state === 'error' ? (c.error ?? { code: null, text: 'Каса не відповідає' }) : null
}

const nextFiscalNo = (db: MoneyDb) => String(Math.max(4_001_000_000, ...db.money.receipts.map((r) => Number(r.number ?? 0))) + 1)

/** one request to the cash register: a failed receipt keeps its tag, so a repeat never issues a second one */
function send(db: MoneyDb, r: Receipt, at: Date, who: Actor): boolean {
  const error = registerProblem(db, r)
  r.attempts.unshift({ at: at.toISOString(), author: who.name, ok: !error })
  r.error = error
  if (error) return false
  r.state = 'done'
  r.number = nextFiscalNo(db)
  r.shiftId = shiftFor(db, r, at).id
  r.at = at.toISOString()
  return true
}

function newReceipt(b: { key?: string; kind: ReceiptKind; till: Till; orderId?: string; method: PayWay; amount: number; sourceId?: string; comment?: string; reason?: string }, at: Date, who: Actor): Receipt {
  const id = crypto.randomUUID()
  return { id, key: b.key, tag: `xprnt-${id}`, number: null, kind: b.kind, state: 'error', companyId: b.till.companyId, branchId: b.till.branchId, shiftId: null, orderId: b.orderId ?? null, method: b.method, amount: cents(b.amount), at: at.toISOString(), posting: posting(who, at, b.reason), error: null, attempts: [], sourceId: b.sourceId ?? null, comment: b.comment?.trim() || undefined, sentAt: null }
}

function logReceipt(db: MoneyDb, r: Receipt, at: Date, who: Actor) {
  const o = db.orders.find((x) => x.id === r.orderId)
  if (!o) return
  const what = r.kind === 'return' ? 'чек повернення' : 'чек'
  log(db, o, who, at, 'documents', r.state === 'error' ? `${what[0].toUpperCase()}${what.slice(1)} не фіскалізовано · ${r.error?.text ?? ''}` : `${r.outside ? 'Внесено фіскалізований' : who.manual ? 'Фіскалізовано вручну' : 'Створено фіскальний'} ${what} ФН ${r.number} · ${formatMoney(r.amount)}`)
}

const failedSale = (db: MoneyDb, orderId: string): Receipt | undefined => db.money.receipts.find((r) => r.orderId === orderId && r.kind === 'sale' && r.state === 'error')

/** why no receipt may be issued for this sum; null: it may */
function saleProblem(db: MoneyDb, o: Order, amount: number): Result<never> | null {
  const m = moneyOf(db, o)
  if (m.missing <= 0) {
    const last = m.receipts.filter((r) => r.kind === 'sale' && r.state === 'done').at(-1)
    if (last) return fail(409, `Чек уже є: ФН ${last.number}`)
    return fail(409, m.received > 0 ? 'Переказ на рахунок чека не потребує' : 'Спершу проведіть оплату')
  }
  if (!(amount > 0)) return fail(422, 'Вкажіть суму')
  if (amount > m.missing) return fail(422, `Без чека лишилось ${formatMoney(m.missing)}`)
  return null
}

export interface NewSale {
  key?: string
  method: PayWay
  amount: number
  reason?: string
  send?: boolean
}

/**
 * Receipt of a sale. If an attempt for this order has failed before, that very receipt is repeated:
 * there is one document per payment, whoever finishes it.
 */
export function issueSale(db: MoneyDb, o: Order, b: NewSale, at: Date, who: Actor): Result<Receipt> {
  const same = b.key && db.money.receipts.find((r) => r.key === b.key)
  if (same) return ok(same)
  const no = saleProblem(db, o, b.amount)
  if (no) return no
  if (!needsReceipt(b.method)) return fail(422, 'Переказ на рахунок чека не потребує')
  const failed = failedSale(db, o.id)
  const r = failed ?? newReceipt({ key: b.key, kind: 'sale', till: tillOf(o), orderId: o.id, method: b.method, amount: b.amount }, at, who)
  if (failed) {
    // another content is another request
    if (r.amount !== cents(b.amount) || r.method !== b.method) r.tag = `xprnt-${crypto.randomUUID()}`
    Object.assign(r, { key: b.key, amount: cents(b.amount), method: b.method })
  } else db.money.receipts.push(r)
  r.posting = posting(who, at, b.reason)
  send(db, r, at, who)
  if (r.state === 'done' && (b.send ?? db.money.settings.rules.sendReceipt)) r.sentAt = at.toISOString()
  logReceipt(db, r, at, who)
  return ok(r)
}

/** the receipt was issued in the cabinet of Вчасно.Каса: only its number comes to us, nothing goes to the tax office */
export function recordOutside(db: MoneyDb, o: Order, b: { key?: string; number: string; at: Date; reason: string }, at: Date, who: Actor): Result<Receipt> {
  const same = b.key && db.money.receipts.find((r) => r.key === b.key)
  if (same) return ok(same)
  const number = b.number.replace(/\s/g, '')
  const known = lookupReceipt(db, o, number)
  if (!known.ok) return known
  if (b.at > at) return fail(422, 'Дата чека ще не настала')
  const failed = failedSale(db, o.id)
  const method = failed?.method ?? paymentsOf(db, o.id).findLast((p) => !p.canceled && needsReceipt(p.method))?.method ?? 'cash'
  const r = failed ?? newReceipt({ kind: 'sale', till: tillOf(o), orderId: o.id, method, amount: known.value.amount }, at, who)
  if (!failed) db.money.receipts.push(r)
  Object.assign(r, { key: b.key, number, amount: known.value.amount, state: 'done', outside: true, error: null, at: b.at.toISOString(), posting: posting(who, at, b.reason) })
  // it belongs to the shift of its day
  r.shiftId = (db.money.shifts.filter(inTill(r)).find((s) => s.openedAt <= r.at && (s.closed?.at ?? '9') >= r.at) ?? shiftFor(db, r, at)).id
  logReceipt(db, r, at, who)
  return ok(r)
}

/** MOCK of the search in Вчасно.Каса: any free number of 10 digits is found, with the sum that has no receipt */
export function lookupReceipt(db: MoneyDb, o: Order, number: string): Result<{ number: string; amount: number }> {
  if (!/^\d{10}$/.test(number)) return fail(422, 'Фіскальний номер має 10 цифр')
  const used = db.money.receipts.find((r) => r.number === number)
  if (used) return fail(409, `Чек уже внесено${used.orderId ? `: ${db.orders.find((x) => x.id === used.orderId)?.number ?? ''}` : ''}`)
  const { missing } = moneyOf(db, o)
  return saleProblem(db, o, missing) ?? ok({ number, amount: missing })
}

export function retryReceipt(db: MoneyDb, r: Receipt, at: Date, who: Actor): Result<Receipt> {
  if (r.state === 'done') return fail(409, `Чек уже фіскалізовано: ФН ${r.number}`)
  if (send(db, r, at, who)) r.posting = posting(who, at, 'Повтор після помилки')
  logReceipt(db, r, at, who)
  return ok(r)
}

export const returnable = (db: MoneyDb, r: Receipt) => (r.kind === 'sale' && r.state === 'done' ? cents(r.amount - sum(db.money.receipts.filter((x) => x.sourceId === r.id).map((x) => x.amount))) : 0)

type Item = Pick<DocItem, 'id' | 'name' | 'unit' | 'qty' | 'price' | 'discount' | 'ready'>

/** what of the order may be returned: its receipts are split by the items, a discount of the order falls on all of them */
export function orderReturn(db: MoneyDb, o: Order, items: Item[]): OrderReturn {
  const receipts = receiptsOf(db, o.id)
  const sales = receipts.filter((r) => r.kind === 'sale' && r.state === 'done')
  const baf = bafMoney(o)
  const back = [...receipts.filter((r) => r.kind === 'return'), ...(o.baf?.refunds ?? [])].flatMap((r) => r.returned ?? [])
  const values = splitSum(sum([baf?.paid ?? 0, ...sales.map((r) => r.amount)]), items.map((i) => i.price - i.discount))
  const sources: OrderReturn['sources'] = sales.map((r) => ({ id: r.id, number: r.number, method: r.method, left: returnable(db, r) }))
  if (baf) sources.push({ id: 'baf', number: baf.number, method: baf.method, left: cents(baf.paid - baf.refunded), baf: true })
  return {
    orderId: o.id,
    number: o.number,
    left: sum(sources.map((r) => r.left)),
    lines: items.map((i, n) => {
      const mine = back.filter((l) => l.itemId === i.id)
      const left = Math.max(0, i.qty - mine.reduce((k, l) => k + l.quantity, 0))
      const rest = Math.max(0, (values[n] * left) / i.qty - sum(mine.filter((l) => l.materials).map((l) => l.sum)))
      return { id: i.id, name: i.name, unit: i.unit, quantity: i.qty, left, value: values[n], rest, made: madeState(o.canceled_from ?? o.status, i.ready) }
    }),
    sources: sources.filter((r) => r.left > 0),
  }
}

export interface NewReturn {
  key?: string
  /** `materials` — ₴ for the materials not used on a started item, besides its pieces */
  items: Array<{ id: string; quantity: number; materials?: number }>
  reason: string
  comment?: string
}

/**
 * Receipt of a return on the basis of the order: chosen items or all of them. The money goes back the way it came;
 * an order paid in two ways gets a receipt for each of them. A transfer paid in BAF goes back without a receipt.
 */
export function returnOrder(db: MoneyDb, o: Order, items: Item[], b: NewReturn, at: Date, who: Actor): Result<Receipt[]> {
  const same = b.key ? db.money.receipts.filter((x) => x.kind === 'return' && x.key === b.key) : []
  if (same.length || (b.key && o.baf?.refunds?.some((x) => x.key === b.key))) return ok(same)
  const base = orderReturn(db, o, items)
  if (base.left <= 0) return fail(409, o.baf?.refunds?.length || receiptsOf(db, o.id).some((r) => r.kind === 'sale' && r.state === 'done') ? 'Чек уже повернено' : 'Чека продажу немає')
  const picked: Record<string, number> = {}
  const materials: Record<string, number> = {}
  for (const i of b.items) {
    const l = base.lines.find((x) => x.id === i.id)
    if (!l) return fail(422, 'Виробу немає в замовленні')
    if (!Number.isInteger(i.quantity) || i.quantity < 0 || !(i.quantity || i.materials) || i.id in picked) return fail(422, `${l.name}: вкажіть кількість`)
    if (i.quantity > l.left) return fail(422, l.left ? `${l.name}: повернути можна до ${formatInt(l.left)} ${l.unit}` : `${l.name}: уже повернено`)
    picked[i.id] = i.quantity
    if (i.materials === undefined) continue
    if (l.made !== 'started') return fail(422, `${l.name}: матеріали повертаються лише за розпочатий виріб`)
    const max = materialsMax(l, i.quantity)
    if (!(i.materials > 0 && i.materials <= max) || cents(i.materials) !== i.materials) return fail(422, `${l.name}: за матеріали можна повернути до ${formatMoney(max)}`)
    materials[i.id] = i.materials
  }
  if (!b.items.length) return fail(422, 'Виберіть вироби')
  if (!b.reason.trim()) return fail(422, 'Вкажіть причину')
  const total = returnSum(base, picked, materials)
  if (!(total > 0)) return fail(422, 'Вибрані вироби нічого не коштують')
  const chosen = base.lines.flatMap((l): ReturnedLine[] => [
    ...(picked[l.id] ? [{ itemId: l.id, name: l.name, quantity: picked[l.id], sum: piecesSum(l, picked[l.id]) }] : []),
    ...(materials[l.id] ? [{ itemId: l.id, name: `${l.name}, невикористані матеріали`, quantity: 0, sum: materials[l.id], materials: true as const }] : []),
  ])
  const parts = splitSum(total, chosen.map((l) => l.sum))
  const lines = chosen.map((l, i) => ({ ...l, sum: parts[i] }))

  const plan = returnParts(base, total).filter((s) => s.part > 0).map((s) => ({ ...s, amount: s.part }))
  const cash = sum(plan.filter((x) => x.method === 'cash').map((x) => x.amount))
  const inDrawer = drawerOf(db, tillOf(o))
  if (cash > inDrawer) return fail(409, `У касі лише ${formatMoney(inDrawer)}`)

  const receipts = plan.flatMap(({ id, method, amount, baf }) => {
    const returned = takeLines(lines, amount)
    const receipt = needsReceipt(method)
    if (baf) (o.baf!.refunds ??= []).push({ id: crypto.randomUUID(), key: b.key, number: nextRefundNo(db), amount, posting: posting(who, at, b.reason), ...(receipt ? {} : { returned }) })
    else refundPayments(db, o, method, amount, b.reason, at, who)
    if (!receipt) return []
    const sale = baf ? undefined : db.money.receipts.find((r) => r.id === id)!
    const r = newReceipt({ key: b.key, kind: 'return', till: sale ?? tillOf(o), orderId: o.id, method, amount, sourceId: sale?.id, comment: b.comment, reason: b.reason }, at, who)
    r.returned = returned
    if (baf) r.baf = o.baf!.number
    db.money.receipts.push(r)
    send(db, r, at, who)
    logReceipt(db, r, at, who)
    return [r]
  })
  log(db, o, who, at, 'payment', `Повернено ${formatMoney(total)} · ${[...new Set(plan.map((x) => WAY_LABEL[x.method]))].join(', ')} · ${b.reason.trim()}`)
  refresh(db, o, who, at)
  return ok(receipts)
}

/** takes lines for this sum; the pieces of a line split between two receipts are counted in the first one */
function takeLines(lines: ReturnedLine[], amount: number): ReturnedLine[] {
  const out: ReturnedLine[] = []
  let need = amount
  for (const l of lines) {
    const part = Math.min(need, l.sum)
    if (part <= 0) continue
    out.push({ ...l, sum: part })
    l.sum = cents(l.sum - part)
    l.quantity = 0
    need = cents(need - part)
  }
  return out
}

/** the sum may be collected from several payments */
function refundPayments(db: MoneyDb, o: Order, method: PayWay, amount: number, reason: string, at: Date, who: Actor) {
  let rest = amount
  for (const p of paymentsOf(db, o.id).filter((x) => !x.canceled && x.method === method)) {
    const part = Math.min(rest, cents(p.amount - sum(p.refunds.map((x) => x.amount))))
    if (part <= 0) continue
    p.refunds.push({ id: crypto.randomUUID(), number: nextRefundNo(db), amount: part, posting: posting(who, at, reason) })
    rest = cents(rest - part)
  }
}

export function moveCash(db: MoneyDb, t: Till, b: { key?: string; kind: 'cashIn' | 'cashOut'; amount: number; comment: string }, at: Date, who: Actor): Result<Receipt> {
  const same = b.key && db.money.receipts.find((r) => r.key === b.key)
  if (same) return ok(same)
  if (!(b.amount > 0)) return fail(422, 'Вкажіть суму')
  const has = drawerOf(db, t)
  if (b.kind === 'cashOut' && b.amount > has) return fail(422, `У касі лише ${formatMoney(has)}`)
  const down = registerProblem(db, t)
  if (down) return fail(409, `Каса недоступна: ${down.text}`)
  const r = newReceipt({ key: b.key, kind: b.kind, till: t, method: 'cash', amount: b.amount, comment: b.comment }, at, who)
  db.money.receipts.push(r)
  send(db, r, at, who)
  return ok(r)
}

// ---------------------------------------------------------------- bank

const asTarget = (db: MoneyDb, id: string, at: Date): Omit<Target, 'same'> | null => {
  const s = db.superOrders.find((x) => x.number === id)
  if (s) {
    const r = rowOf(db, s, at)
    return { target: 'merged', id: s.number, number: s.number, client: s.payerName, createdAt: s.createdAt, due: s.invoice ? r.due : 0 }
  }
  const o = db.orders.find((x) => x.id === id || x.number === id)
  if (!o || ['canceled', 'returned'].includes(o.status)) return null
  // the money of such an order goes to its super-order
  if (o.super_order_id && findMerged(db, o.super_order_id)) return asTarget(db, o.super_order_id, at)
  return { target: 'order', id: o.id, number: o.number, client: o.customer_name, createdAt: o.created_at, due: moneyOf(db, o).due }
}
const byNumber = (db: MoneyDb, n: string, at: Date) => asTarget(db, db.superOrders.find((s) => s.invoice?.number === n)?.number ?? n, at)
const sellerOf = (db: MoneyDb, t: Pick<Target, 'target' | 'id'>) => (t.target === 'merged' ? findMerged(db, t.id)?.invoice?.companyId : db.orders.find((o) => o.id === t.id)?.company_id)
const partyKey = (s: string) => s.toLowerCase().replace(/[«»"'ʼ’]/g, '').trim()

/** unpaid documents an operation may close: the same payer and the same sum first */
export function targets(db: MoneyDb, op: Pick<BankOperation, 'amount' | 'allocations' | 'refunds' | 'party'> | null, q: string, at: Date): Target[] {
  const need = q.trim().toLowerCase()
  const left = op ? operationLeft(op) : -1
  const seen = new Set<string>()
  const list: Target[] = []
  for (const id of [...db.superOrders.filter((s) => s.invoice).map((s) => s.number), ...db.orders.filter((o) => o.payment_status !== 'paid' && o.payment_status !== 'refunded' && !o.super_order_id && !o.is_reprint).map((o) => o.id)]) {
    const t = asTarget(db, id, at)
    if (!t || t.due <= 0 || seen.has(t.id)) continue
    seen.add(t.id)
    if (need && ![t.number, t.client, String(t.due), formatMoney(t.due)].some((x) => x.toLowerCase().replace(/\s/g, ' ').includes(need))) continue
    list.push({ ...t, same: t.due === left })
  }
  const mine = (t: Target) => (op && partyKey(t.client) === partyKey(op.party) ? 0 : 1)
  return list.sort((a, b) => mine(a) - mine(b) || Number(b.same) - Number(a.same) || a.createdAt.localeCompare(b.createdAt))
}

/** less than the debt of an order that has to be paid at once */
const short = (db: MoneyDb, t: Pick<Target, 'target' | 'id' | 'due'>, amount: number) => t.target === 'order' && amount < t.due && !onContract(db, db.orders.find((o) => o.id === t.id)!.customer_id)

export function hintOf(db: MoneyDb, op: BankOperation, at: Date): Hint | null {
  if (op.kind !== 'income' || op.allocations.length || operationLeft(op) <= 0) return null
  const hint = (t: Omit<Target, 'same'>, why: string): Hint => ({ target: t.target, id: t.id, number: t.number, due: t.due, why })
  for (const n of numbersIn(op.purpose)) {
    const t = byNumber(db, n, at)
    if (t && t.due > 0) return hint(t, sellerOf(db, t) !== op.companyId ? 'інша компанія' : short(db, t, operationLeft(op)) ? `менше за борг на ${formatMoney(cents(t.due - operationLeft(op)))}` : 'номер у призначенні')
  }
  // somebody has posted this transfer in the order already
  const typed = db.money.payments.find((p) => p.companyId === op.companyId && p.method === 'bank' && p.posting.manual && !p.operationId && !p.canceled && p.amount === operationLeft(op))
  const typedFor = typed && asTarget(db, typed.orderId, at)
  if (typedFor) return hint(typedFor, 'внесено вручну')
  const all = targets(db, op, '', at)
  const own = all.filter((t) => partyKey(t.client) === partyKey(op.party))
  const exact = own.find((t) => t.same) ?? (all.filter((t) => t.same).length === 1 ? all.find((t) => t.same) : undefined)
  if (exact) return hint(exact, 'сума збігається')
  return own.length ? hint(own[0], own.length > 1 ? `той самий платник · ${own.length}` : 'той самий платник') : null
}

/** a payment entered by hand before the statement had it: the operation proves it instead of paying again */
function enteredByHand(db: MoneyDb, t: Pick<Target, 'target' | 'id'>, amount: number) {
  if (t.target === 'order') {
    const p = db.money.payments.find((x) => x.orderId === t.id && !x.canceled && x.method === 'bank' && x.posting.manual && !x.operationId && x.amount === amount)
    return p && { id: p.id, link: (op: BankOperation, at: Date) => Object.assign(p, { operationId: op.id, confirmedAt: at.toISOString() }) }
  }
  const taken = new Set(db.money.operations.flatMap((o) => o.allocations.map((a) => a.paymentId)))
  const p = findMerged(db, t.id)?.payments.find((x) => x.method === 'bank' && x.amount === amount && !taken.has(x.id))
  return p && { id: p.id, link: () => undefined }
}

export function allocate(db: MoneyDb, op: BankOperation, items: Array<{ id: string; amount: number }>, at: Date, who: Actor): Result<BankOperation> {
  if (op.kind !== 'income') return fail(409, 'Це не надходження від клієнта')
  if (!items.length) return fail(422, 'Виберіть замовлення')
  if (items.some((i) => !(i.amount > 0))) return fail(422, 'Вкажіть суму')
  if (new Set(items.map((i) => i.id)).size !== items.length) return fail(422, 'Замовлення вибрано двічі')
  const total = sum(items.map((i) => i.amount))
  if (total > operationLeft(op)) return fail(422, `Нерознесено лише ${formatMoney(operationLeft(op))}`)
  // everything is checked before anything is written
  const plan: Array<{ t: Omit<Target, 'same'>; amount: number; known: ReturnType<typeof enteredByHand> }> = []
  for (const i of items) {
    const t = asTarget(db, i.id, at)
    if (!t) return fail(404, 'Замовлення не знайдено')
    if (plan.some((x) => x.t.id === t.id)) return fail(422, `${t.number} вибрано двічі`)
    const known = enteredByHand(db, t, i.amount)
    if (!known && i.amount > t.due) return fail(422, t.due > 0 ? `${t.number}: до сплати ${formatMoney(t.due)}` : `${t.number} вже оплачено`)
    plan.push({ t, amount: cents(i.amount), known })
  }
  for (const { t, amount, known } of plan) {
    let paymentId: string | null = known?.id ?? null
    known?.link(op, at)
    if (!known && t.target === 'order') {
      const r = addPayment(db, db.orders.find((o) => o.id === t.id)!, { method: 'bank', amount, at: new Date(op.at), externalId: op.documentNo, operationId: op.id }, at, who)
      if (!r.ok) return r
      paymentId = r.value.id
    } else if (!known) {
      const s = findMerged(db, t.id) as SuperOrder
      const r = payMerged(db, s, { method: 'bank', amount, at: new Date(op.at), number: nextPaymentNo(db) }, at, who.name)
      if (!r.ok) return r
      paymentId = s.payments.at(-1)!.id
      for (const o of r.value.closed) log(db, o, who, at, 'payment', `Оплачено через ${s.number} · ${formatMoney(Number(o.total_price))}`)
    }
    op.allocations.push({ target: t.target, id: t.id, number: t.number, amount, paymentId, posting: posting(who, at) })
  }
  return ok(op)
}

export function unallocate(db: MoneyDb, op: BankOperation, reason: string, at: Date, who: Actor): Result<BankOperation> {
  if (!op.allocations.length) return fail(409, 'Оплату ще не рознесено')
  if (!reason.trim()) return fail(422, 'Вкажіть причину')
  const merged = op.allocations.find((a) => a.target === 'merged')
  if (merged) return fail(409, `${merged.number}: оплату зведеного скасувати не можна`)
  const payments = op.allocations.map((a) => db.money.payments.find((p) => p.id === a.paymentId)!)
  if (payments.some((p) => p.refunds.length)) return fail(409, 'За цією оплатою вже є повернення')
  for (const p of payments) {
    const r = cancelPayment(db, p, reason, at, who, true)
    if (!r.ok) return r
  }
  op.allocations = []
  return ok(op)
}

/** a draft of the payment in the bank: a person signs it there */
export function refundOperation(op: BankOperation, b: { amount: number; iban: string; purpose: string; reason: string }, at: Date, who: Actor): Result<BankOperation> {
  if (op.kind !== 'income') return fail(409, 'Це не надходження від клієнта')
  const left = operationLeft(op)
  if (!(b.amount > 0)) return fail(422, 'Вкажіть суму')
  if (b.amount > left) return fail(422, `Повернути можна до ${formatMoney(left)}`)
  if (!b.purpose.trim()) return fail(422, 'Вкажіть призначення')
  op.refunds.push({ amount: cents(b.amount), iban: b.iban, purpose: b.purpose.trim(), reason: b.reason, posting: posting(who, at, b.reason) })
  return ok(op)
}

/** «Внести надходження»: the statement does not have it yet, or the bank is not connected */
export function addIncome(db: MoneyDb, b: { key?: string; companyId: string; service: 'privat' | 'mono'; targetId: string; amount: number; at: Date; documentNo: string; party: string }, at: Date, who: Actor): Result<BankOperation> {
  const id = `manual-${b.key ?? crypto.randomUUID()}`
  const same = db.money.operations.find((o) => o.id === id)
  if (same) return ok(same)
  const documentNo = b.documentNo.trim()
  if (!documentNo) return fail(422, 'Вкажіть номер документа')
  if (!(b.amount > 0)) return fail(422, 'Вкажіть суму')
  if (b.at > at) return fail(422, 'Дата зарахування ще не настала')
  const twin = db.money.operations.find((o) => o.companyId === b.companyId && o.documentNo === documentNo && o.amount === b.amount && o.kind === 'income')
  if (twin) return fail(409, `Документ № ${documentNo} на ${formatMoney(b.amount)} уже є в «Банку»`)
  const op: BankOperation = { id, externalId: id, companyId: b.companyId, bank: b.service, account: connection(db, b.companyId, b.service).name, documentNo, at: b.at.toISOString(), party: b.party.trim() || '—', partyCode: null, purpose: 'Внесено вручну', amount: cents(b.amount), kind: 'income', manual: posting(who, at), allocations: [], refunds: [] }
  const r = allocate(db, op, [{ id: b.targetId, amount: b.amount }], at, who)
  if (!r.ok) return r
  db.money.operations.push(op)
  return ok(op)
}

/** connected accounts of all companies; `sums` (today in and out, the balance) only when they are asked for */
export function bankAccounts(db: MoneyDb, at: Date, withSums: boolean): BankAccount[] {
  const day = at.toDateString()
  return db.ownCompanies.flatMap((c) =>
    (['privat', 'mono'] as const).flatMap((bank): BankAccount[] => {
      const conn = connection(db, c.id, bank)
      if (conn.state === 'off') return []
      const account = { id: `${c.id}:${bank}`, companyId: c.id, company: shortName(c), bank, account: conn.name }
      if (!withSums) return [account]
      const amounts = db.money.operations.filter((o) => o.companyId === c.id && o.bank === bank).map((o) => ({ amount: o.amount, today: new Date(o.at).toDateString() === day }))
      const sum = (of: typeof amounts) => cents(of.reduce((n, o) => n + o.amount, 0))
      const today = amounts.filter((o) => o.today)
      // MOCK: the balance before the first operation of the statement; a real one comes from the bank
      return [{ ...account, sums: { in: sum(today.filter((o) => o.amount > 0)), out: sum(today.filter((o) => o.amount < 0)), balance: cents(20_000 + sum(amounts)) } }]
    }),
  )
}

/** operations from the bank. Known ones are skipped, those entered by hand are confirmed, the numbers find their orders */
export function loadOperations(db: MoneyDb, incoming: BankOperation[], at: Date): { added: number; allocated: number; confirmed: number } {
  const res = { added: 0, allocated: 0, confirmed: 0 }
  for (const op of incoming) {
    if (db.money.operations.some((o) => o.externalId === op.externalId && o.companyId === op.companyId)) continue
    const twin = db.money.operations.find((o) => o.manual && o.externalId === o.id && o.companyId === op.companyId && o.documentNo === op.documentNo && o.amount === op.amount)
    if (twin) {
      // the row stays one: what the bank says replaces what was typed, the allocations stay
      Object.assign(twin, { externalId: op.externalId, bank: op.bank, account: op.account, at: op.at, party: op.party, partyCode: op.partyCode, purpose: op.purpose })
      for (const a of twin.allocations) {
        const p = db.money.payments.find((x) => x.id === a.paymentId)
        if (p) p.confirmedAt = at.toISOString()
      }
      res.confirmed++
      continue
    }
    // money of the service is not a payment of a client
    if (op.kind === 'income' && payoutService(db, op)) op.kind = 'payout'
    db.money.operations.push(op)
    res.added++
    if (op.kind === 'income' && db.money.settings.rules.allocateByNumber && allocateByNumber(db, op, at)) res.allocated++
  }
  return res
}

/** only an exact number of an order of the same company; the rest of the money waits as an overpayment */
function allocateByNumber(db: MoneyDb, op: BankOperation, at: Date): boolean {
  let done = false
  for (const n of numbersIn(op.purpose)) {
    const t = byNumber(db, n, at)
    const left = operationLeft(op)
    if (!t || left <= 0 || sellerOf(db, t) !== op.companyId || op.allocations.some((a) => a.id === t.id)) continue
    const known = enteredByHand(db, t, left)
    // a short transfer waits for a person
    if (!known && short(db, t, left)) continue
    const amount = known ? left : Math.min(left, t.due)
    if (amount > 0 && allocate(db, op, [{ id: t.id, amount }], at, system).ok) done = true
  }
  return done
}

// ---------------------------------------------------------------- payouts of LiqPay and monopay

const PARTY: Record<AcquiringId, RegExp> = { liqpay: /liq\s?pay|відшкодування[^.]*еквайринг/i, monopay: /mono\s?pay|plata by mono/i }

/** whose payout it is: the service has to pay to the very account it is tied to */
export const payoutService = (db: MoneyDb, op: Pick<BankOperation, 'companyId' | 'bank' | 'party' | 'purpose' | 'amount'>): AcquiringId | null =>
  op.amount > 0 ? ((['liqpay', 'monopay'] as const).find((s) => connection(db, op.companyId, s).account === op.bank && PARTY[s].test(`${op.party} ${op.purpose}`)) ?? null) : null

const dayOf = (iso: string) => new Date(iso).toLocaleDateString('sv-SE')
/** «за 24.11.2026», otherwise the day before the money came */
function payoutDay(op: BankOperation): string {
  const m = op.purpose.match(/(\d{2})\.(\d{2})\.(\d{4})/)
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  const d = new Date(op.at)
  d.setDate(d.getDate() - 1)
  return dayOf(d.toISOString())
}

/** the payments a payout is for; the fee is taken from the statement, else it is what is missing in the payout */
export function payoutOf(db: MoneyDb, op: BankOperation): Payout | null {
  const service = op.kind === 'payout' ? payoutService(db, op) : null
  if (!service) return null
  const day = payoutDay(op)
  const payments = db.money.payments.filter((p) => p.companyId === op.companyId && !p.canceled && PAID_BY[service].includes(p.method) && dayOf(p.at) === day).sort((a, b) => a.at.localeCompare(b.at))
  const gross = sum(payments.map((p) => p.amount))
  const fee = feeIn(op.purpose) ?? Math.max(0, cents(gross - op.amount))
  const fees = splitSum(fee, payments.map((p) => p.amount))
  return {
    service,
    day,
    count: payments.length,
    gross,
    fee,
    gap: cents(op.amount + fee - gross),
    payments: payments.map((p, i) => {
      const o = db.orders.find((x) => x.id === p.orderId)
      return { id: p.id, number: p.number, orderNumber: o?.number ?? '—', client: o?.customer_name ?? '—', method: p.method, at: p.at, amount: p.amount, fee: fees[i] }
    }),
  }
}

/** the payout that has brought this payment to the account */
export function paidOut(db: MoneyDb, p: Payment): { operationId: string; at: string; fee: number } | null {
  for (const op of db.money.operations) {
    if (op.kind !== 'payout' || op.companyId !== p.companyId || op.at < p.at) continue
    const fee = payoutOf(db, op)?.payments.find((x) => x.id === p.id)?.fee
    if (fee !== undefined) return { operationId: op.id, at: op.at, fee }
  }
  return null
}

export const allocationStatus = (db: MoneyDb, a: Allocation) => db.orders.find((o) => o.id === a.id)?.status ?? null
