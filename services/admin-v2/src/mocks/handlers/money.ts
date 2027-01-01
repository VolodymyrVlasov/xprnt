import { delay, http, HttpResponse } from 'msw'

import { byPreference, currencyOf, limitLeft } from '@/features/companies/model'
import type { CompanyAccount } from '@/features/companies/types'
import { BANK_LABEL, isAcquiring, operationLeft, operationState, registerKey, SERVICE_LABEL, servicesOf, splitSum, WAY_LABEL } from '@/features/money/model'
import type { BankId, BankOperation, CompanyShift, Connection, MoneyRules, NewConnection, OperationRow, OperationView, Payout, PayoutRow, PayWay, Receipt, ReceiptPage, ReceiptRow, ReceiptView, ServiceId, ShiftView, Till } from '@/features/money/types'
import { cents } from '@/features/merged/model'
import { now } from '@/lib/clock'
import type { Order, User } from '@/types'

import { foreignOrder, scopeOf, visibleBranches } from '../branchScope'
import { db, saveDb } from '../db'
import { find as findMerged, type Result } from '../mergedStore'
import * as store from '../moneyStore'
import { switchedOff } from '../settingsStore'
import { afterPaid, orderItemsOf } from './orderDoc'
import { API, cursorPage, error, handle } from './utils'

// «Каса», «Банк» and their connections (docs/admin-design/specs/33-cash-bank.md). Mock contract, ours until the backend has one.

type Ctx = Parameters<Parameters<typeof handle>[0]>[0]
type Resolver = (ctx: Ctx) => Response | Promise<Response>

const me = (u: User): store.Actor => ({ name: `${u.name} ${u.lastname ?? ''}`.trim(), manual: true })
/** an order that has become paid tells the client about it; the parts of a super-order are paid by one invoice */
const watchPaid = (f: Resolver): Resolver => async (c) => {
  const waiting = db.orders.filter((o) => o.payment_status !== 'paid')
  const r = await f(c)
  const paid = waiting.filter((o) => o.payment_status === 'paid')
  paid.forEach((o) => afterPaid(o, c.user))
  if (paid.length) saveDb()
  return r
}
/** the register and the bank: admin and manager */
const staff = (f: Resolver) => handle((c) => (c.user.role.role === 'admin' || c.user.role.role === 'manager' ? watchPaid(f)(c) : error(403, 'Немає доступу до каси й банку')))
/** the keys: admin only */
const admin = (f: Resolver) => handle((c) => (c.user.role.role === 'admin' ? watchPaid(f)(c) : error(403, 'Доступно лише адміністратору')))

function done<T>(r: Result<T>, view: (v: T) => unknown = (v) => v, status = 200) {
  if (!r.ok) return error(r.status, r.detail)
  saveDb()
  return HttpResponse.json(view(r.value) as object, { status })
}
const orderBy = (ref: string) => db.orders.find((o) => o.id === ref || o.number === ref)
const onOrder = (f: (o: Order, c: Ctx) => Response | Promise<Response>) =>
  staff((c) => {
    const o = orderBy(decodeURIComponent(String(c.params.ref)))
    return o ? f(o, c) : error(404, 'Замовлення не знайдено')
  })
const onReceipt = (f: (r: Receipt, c: Ctx) => Response | Promise<Response>) =>
  staff((c) => {
    const r = db.money.receipts.find((x) => x.id === decodeURIComponent(String(c.params.id)))
    return r && visibleBranches(c.user).includes(r.branchId) ? f(r, c) : error(404, 'Чек не знайдено')
  })
const onOperation = (f: (o: BankOperation, c: Ctx) => Response | Promise<Response>) =>
  staff((c) => {
    const o = db.money.operations.find((x) => x.id === decodeURIComponent(String(c.params.id)))
    return o ? f(o, c) : error(404, 'Операцію не знайдено')
  })
const list = (url: URL, name: string) => url.searchParams.get(name)?.split(',')
const has = (values: Array<string | null | undefined>, q: string) => values.some((v) => v?.toLowerCase().replace(/\s/g, ' ').includes(q))
const query = (url: URL) => (url.searchParams.get('q') ?? '').trim().toLowerCase()
const inPeriod = (url: URL, at: string) => {
  const day = new Date(at).toLocaleDateString('sv-SE')
  return day >= (url.searchParams.get('from') ?? '') && day <= (url.searchParams.get('to') ?? '9')
}

// ---------------------------------------------------------------- views

const branchName = (id: string) => db.branches.find((b) => b.id === id)?.name ?? ''
function receiptRow(r: Receipt): ReceiptRow {
  const o = r.orderId ? orderBy(r.orderId) : undefined
  return { ...r, companyName: store.companyName(db, r.companyId), branchName: branchName(r.branchId), orderNumber: o?.number ?? null, client: o?.customer_name ?? null }
}

export function receiptView(r: Receipt): ReceiptView {
  const o = r.orderId ? orderBy(r.orderId) : undefined
  // a part of the sum is one line: a receipt has to match its lines
  const items = o && r.kind === 'sale' && r.amount === Number(o.total_price) ? orderItemsOf(o.id) : []
  const sums = splitSum(r.amount, items.map((i) => i.price - i.discount))
  const payment = o ? (store.paymentsOf(db, o.id).findLast((p) => !p.canceled && p.method === r.method) ?? null) : null
  const vat = db.ownCompanies.find((c) => c.id === r.companyId)?.vat
  return {
    ...receiptRow(r),
    register: store.register(db, r).name || '—',
    shiftNumber: db.money.shifts.find((s) => s.id === r.shiftId)?.number ?? null,
    vat: vat && (r.kind === 'sale' || r.kind === 'return') ? cents(r.amount / 6) : null,
    lines: r.returned?.length
      ? r.returned.map((l) => ({ name: l.name, quantity: l.quantity || 1, price: cents(l.sum / (l.quantity || 1)), sum: l.sum }))
      : items.length
        ? items.map((i, n) => ({ name: i.name, quantity: i.qty, price: cents(sums[n] / i.qty), sum: sums[n] }))
        : o
          ? [{ name: `Друкована продукція, замовлення ${o.number}`, quantity: 1, price: r.amount, sum: r.amount }]
          : [],
    payment,
    payout: payment && r.kind === 'sale' ? store.paidOut(db, payment) : null,
    source: r.sourceId ? { id: r.sourceId, number: db.money.receipts.find((x) => x.id === r.sourceId)?.number ?? null } : null,
    returns: db.money.receipts.filter((x) => x.sourceId === r.id).map((x) => ({ id: x.id, number: x.number, amount: x.amount, state: x.state })),
    returnable: store.returnable(db, r),
  }
}

const shiftView = (s: (typeof db.money.shifts)[number]): ShiftView => ({ ...s, ...store.shiftTotals(db, s), companyName: store.companyName(db, s.companyId), branchName: branchName(s.branchId) })

function payoutRow(p: Payout | null): PayoutRow | null {
  if (!p) return null
  const { service, day, count, gross, fee, gap } = p
  return { service, day, count, gross, fee, gap }
}
const operationRow = (o: BankOperation, hints = true): OperationRow => ({ ...o, companyName: store.companyName(db, o.companyId), state: operationState(o), left: operationLeft(o), hint: hints ? store.hintOf(db, o, now()) : null, payout: payoutRow(store.payoutOf(db, o)) })
function operationView(o: BankOperation): OperationView {
  return {
    ...operationRow(o),
    payout: store.payoutOf(db, o),
    targets: o.allocations.map((allocation) => {
      const order = allocation.target === 'order' ? orderBy(allocation.id) : undefined
      const merged = order ? undefined : findMerged(db, allocation.id)
      return { allocation, contact: order?.contact_name ?? merged?.payerName ?? '—', status: store.allocationStatus(db, allocation), total: order ? Number(order.total_price) : (merged?.invoice?.amount ?? allocation.amount) }
    }),
  }
}

const BY_METHOD = (r: Receipt): PayWay | 'service' => (r.kind === 'cashIn' || r.kind === 'cashOut' ? 'service' : r.method)

/** a register of every company that takes cash and cards, in every branch of the request */
const tills = (scope: string[]) => scope.flatMap((branchId) => db.ownCompanies.filter((c) => c.retail || store.openShift(db, { companyId: c.id, branchId })).map((c) => ({ c, companyId: c.id, branchId })))
const tillAt = (params: Ctx['params'], user: User): Till | null => {
  const till = { companyId: String(params.companyId), branchId: String(params.branchId) }
  return visibleBranches(user).includes(till.branchId) && db.ownCompanies.some((c) => c.id === till.companyId) ? till : null
}

export const moneyHandlers = [
  // -------------------------------------------------------------- receipts
  http.get(
    `${API}/fiscal/receipts`,
    staff((ctx) => {
      const { url } = ctx
      const scope = scopeOf(ctx)
      const q = query(url)
      const [companies, methods, states, by] = ['companies', 'methods', 'states', 'by'].map((n) => list(url, n))
      const period = db.money.receipts.filter((r) => scope.includes(r.branchId)).filter((r) => (url.searchParams.get('tab') === 'errors' ? r.state === 'error' : inPeriod(url, r.at))).map(receiptRow)
      const all = period
        .filter((r) => !companies || companies.includes(r.companyId))
        .filter((r) => !methods || methods.includes(BY_METHOD(r)))
        .filter((r) => !states || states.includes(r.state))
        .filter((r) => !by || by.includes(r.posting.manual ? 'manual' : 'system'))
        .filter((r) => !q || has([r.number, r.orderNumber, r.client, r.companyName, String(r.amount)], q))
        // what is not issued needs a person: first
        .sort((a, b) => Number(b.state === 'error') - Number(a.state === 'error') || b.at.localeCompare(a.at))
      const count = <K extends string>(key: (r: ReceiptRow) => K) => period.reduce<Partial<Record<K, number>>>((m, r) => ({ ...m, [key(r)]: (m[key(r)] ?? 0) + 1 }), {})
      const page: ReceiptPage = {
        ...cursorPage(url, all),
        facets: {
          companies: count((r) => r.companyId) as Record<string, number>,
          methods: count(BY_METHOD),
          states: { done: 0, error: 0, ...count((r) => r.state) },
          by: { system: 0, manual: 0, ...count((r) => (r.posting.manual ? 'manual' : 'system')) },
        },
      }
      return HttpResponse.json(page)
    }),
  ),
  http.get(`${API}/fiscal/receipts/errors/count`, staff((ctx) => HttpResponse.json({ count: db.money.receipts.filter((r) => r.state === 'error' && scopeOf(ctx).includes(r.branchId)).length }))),
  /** orders for «Фіскалізувати чек»: those without a receipt first */
  http.get(
    `${API}/fiscal/orders`,
    staff((ctx) => {
      const q = query(ctx.url)
      const scope = scopeOf(ctx)
      const rows = db.orders.filter((o) => scope.includes(o.branch_id) && (o.payment_status === 'paid' || db.money.payments.some((p) => p.orderId === o.id && !p.canceled)) && (!q || has([o.number, o.customer_name, o.contact_name], q))).map((o) => store.moneyOf(db, o))
      return HttpResponse.json(rows.filter((m) => m.missing > 0 || (q && (m.fiscalized > 0 || (m.baf && m.baf.paid > m.baf.refunded)))).sort((a, b) => Number(b.missing > 0) - Number(a.missing > 0)).slice(0, 30))
    }),
  ),
  http.get(`${API}/fiscal/receipts/:id`, onReceipt((r) => HttpResponse.json(receiptView(r)))),
  http.post(
    `${API}/fiscal/receipts`,
    staff(async ({ request, user }) => {
      const b = (await request.json()) as store.NewSale & { orderId: string }
      const o = orderBy(b.orderId)
      if (!o || foreignOrder(o.id, user)) return error(422, 'Виберіть замовлення')
      await delay(500)
      return done(store.issueSale(db, o, b, now(), me(user)), receiptView, 201)
    }),
  ),
  http.get(
    `${API}/fiscal/lookup`,
    staff(({ url }) => {
      const o = orderBy(url.searchParams.get('orderId') ?? '')
      return o ? done(store.lookupReceipt(db, o, url.searchParams.get('number') ?? ''), (v) => ({ ...v, register: store.register(db, store.tillOf(o)).name })) : error(422, 'Виберіть замовлення')
    }),
  ),
  http.post(
    `${API}/fiscal/receipts/outside`,
    staff(async ({ request, user }) => {
      const b = (await request.json()) as { key?: string; orderId: string; number: string; at: string; reason: string }
      const o = orderBy(b.orderId)
      return o && !foreignOrder(o.id, user) ? done(store.recordOutside(db, o, { ...b, at: new Date(b.at) }, now(), me(user)), receiptView, 201) : error(422, 'Виберіть замовлення')
    }),
  ),
  http.post(`${API}/fiscal/receipts/:id/retry`, onReceipt(async (r, { user }) => (await delay(500), done(store.retryReceipt(db, r, now(), me(user)), receiptView)))),
  http.post(
    `${API}/fiscal/receipts/:id/send`,
    onReceipt((r) => {
      if (r.state !== 'done') return error(409, 'Чек ще не фіскалізовано')
      r.sentAt = now().toISOString()
      saveDb()
      return HttpResponse.json(receiptView(r))
    }),
  ),

  // -------------------------------------------------------------- shifts
  http.get(
    `${API}/fiscal/shifts`,
    staff((ctx) =>
      HttpResponse.json(
        tills(scopeOf(ctx)).map(({ c, ...till }): CompanyShift => {
          const s = store.openShift(db, till)
          const year = now().getFullYear()
          return { ...till, companyName: store.companyName(db, c.id), branchName: branchName(till.branchId), register: store.register(db, till).name, drawer: store.drawerOf(db, till), ...(ctx.user.role.role === 'admin' && { limitLeft: limitLeft(c.tax, year, store.incomeOf(db, c, year)) }), shift: s ? shiftView(s) : null }
        }),
      ),
    ),
  ),
  http.get(`${API}/fiscal/shifts/closed`, staff((ctx) => {
    const scope = scopeOf(ctx)
    const page = cursorPage(ctx.url, db.money.shifts.filter((s) => s.closed && scope.includes(s.branchId)).sort((a, b) => b.closed!.at.localeCompare(a.closed!.at)))
    return HttpResponse.json({ ...page, items: page.items.map(shiftView) })
  })),
  http.post(
    `${API}/fiscal/shifts/:companyId/:branchId/cash`,
    staff(async ({ params, request, user }) => {
      const till = tillAt(params, user)
      if (!till) return error(404, 'Касу не знайдено')
      const b = (await request.json()) as { key?: string; kind: 'cashIn' | 'cashOut'; amount: number; comment: string }
      return done(store.moveCash(db, till, b, now(), me(user)), receiptRow, 201)
    }),
  ),
  http.post(
    `${API}/fiscal/shifts/:companyId/:branchId/close`,
    staff(async ({ params, user }) => {
      const till = tillAt(params, user)
      if (!till) return error(404, 'Касу не знайдено')
      await delay(500)
      return done(store.closeShift(db, till, now(), me(user)), shiftView)
    }),
  ),

  // -------------------------------------------------------------- payments of an order
  http.get(`${API}/orders/:ref/money`, onOrder((o) => HttpResponse.json(store.moneyOf(db, o)))),
  http.get(`${API}/orders/:ref/returnable`, onOrder((o) => HttpResponse.json(store.orderReturn(db, o, orderItemsOf(o.id))))),
  http.post(
    `${API}/orders/:ref/return`,
    onOrder(async (o, { request, user }) => {
      const b = (await request.json()) as store.NewReturn
      await delay(500)
      return done(store.returnOrder(db, o, orderItemsOf(o.id), b, now(), me(user)), (rs) => rs.map(receiptRow), 201)
    }),
  ),
  http.post(
    `${API}/orders/:ref/payments`,
    onOrder(async (o, { request, user }) => {
      const b = (await request.json()) as Omit<store.NewPayment, 'at'> & { at?: string; receipt?: boolean; send?: boolean }
      // the service may know about the payment already: then it is posted as its own, and the manual one is not needed
      const found = b.method === 'liqpay' || b.method === 'monopay' ? store.checkGateway(db, o, now()) : null
      if (found && (!found.ok || found.value)) return done(found, () => ({ money: store.moneyOf(db, o), found: true, receipt: store.receiptsOf(db, o.id).at(-1) ?? null }))
      if (!store.wayOn(db, b.method)) return error(409, `${WAY_LABEL[b.method]}: модуль вимкнено`)
      const paid = store.addPayment(db, o, { ...b, at: b.at ? new Date(b.at) : undefined, operationId: undefined }, now(), me(user))
      if (!paid.ok) return done(paid)
      // the payment stays even if the register is down: the receipt waits in «Помилки»
      const issued = b.receipt && b.method !== 'bank' && !switchedOff('kasa') ? store.issueSale(db, o, { key: b.key, method: b.method, amount: b.amount, reason: b.reason, send: b.send }, now(), me(user)) : null
      return done(paid, () => ({ money: store.moneyOf(db, o), found: false, receipt: issued?.ok ? issued.value : null }), 201)
    }),
  ),
  http.post(`${API}/orders/:ref/payments/check`, onOrder((o) => done(store.checkGateway(db, o, now()), (payment) => ({ payment, money: store.moneyOf(db, o) })))),
  http.post(
    `${API}/orders/:ref/pay-link`,
    onOrder(async (o, { request }) => {
      const { method } = (await request.json()) as { method: 'liqpay' | 'monopay' }
      const { due } = store.moneyOf(db, o)
      if (!store.wayOn(db, method)) return error(409, `${WAY_LABEL[method]}: модуль вимкнено`)
      if (due <= 0) return error(409, 'Замовлення вже оплачено')
      return HttpResponse.json({ url: `https://${method}.example/${o.number}`, method, amount: due, until: new Date(now().getTime() + 3 * 86_400_000).toISOString() })
    }),
  ),
  http.post(
    `${API}/payments/:id/cancel`,
    staff(async ({ params, request, user }) => {
      const p = db.money.payments.find((x) => x.id === decodeURIComponent(String(params.id)))
      const { reason } = (await request.json()) as { reason: string }
      return p && !foreignOrder(p.orderId, user) ? done(store.cancelPayment(db, p, reason, now(), me(user))) : error(404, 'Оплату не знайдено')
    }),
  ),

  // -------------------------------------------------------------- bank
  http.get(
    `${API}/bank/operations`,
    staff(({ url }) => {
      const q = query(url)
      const tab = url.searchParams.get('tab')
      const [accounts, states, by] = ['accounts', 'states', 'by'].map((n) => list(url, n))
      const [min, max] = ['min', 'max'].map((n) => (url.searchParams.has(n) ? Number(url.searchParams.get(n)) : null))
      const all = db.money.operations
        .filter((o) => inPeriod(url, o.at))
        .filter((o) => !accounts || accounts.includes(`${o.companyId}:${o.bank}`))
        .filter((o) => (min === null || Math.abs(o.amount) >= min) && (max === null || Math.abs(o.amount) <= max))
        .filter((o) => !by || by.includes(o.allocations.some((a) => a.posting.manual) || o.manual ? 'manual' : 'system'))
        .filter((o) => !q || has([o.party, o.purpose, o.documentNo, String(Math.abs(o.amount)), ...o.allocations.map((a) => a.number)], q))
        .filter((o) => {
          const s = operationState(o)
          if (states && !states.includes(s)) return false
          if (tab === 'new') return s === 'new' || s === 'over'
          return tab === 'in' ? o.amount > 0 : tab === 'out' ? o.amount < 0 : true
        })
        .sort((a, b) => b.at.localeCompare(a.at))
      const page = cursorPage(url, all)
      return HttpResponse.json({ ...page, items: page.items.map((o) => operationRow(o)) })
    }),
  ),
  // balances are the admin's: the server leaves them out for a manager
  http.get(`${API}/bank/accounts`, staff(({ user }) => HttpResponse.json(store.bankAccounts(db, now(), user.role.role === 'admin')))),
  http.get(`${API}/bank/operations/new/count`, staff(() => HttpResponse.json({ count: db.money.operations.filter((o) => ['new', 'over'].includes(operationState(o))).length }))),
  http.get(
    `${API}/bank/targets`,
    staff(({ url }) => {
      const op = db.money.operations.find((o) => o.id === url.searchParams.get('operationId')) ?? null
      return HttpResponse.json(store.targets(db, op, url.searchParams.get('q') ?? '', now()).slice(0, 30))
    }),
  ),
  http.post(
    `${API}/bank/operations`,
    staff(async ({ request, user }) => {
      const b = (await request.json()) as Omit<Parameters<typeof store.addIncome>[1], 'at'> & { at: string }
      return done(store.addIncome(db, { ...b, at: new Date(b.at) }, now(), me(user)), operationView, 201)
    }),
  ),
  http.post(
    `${API}/bank/sync`,
    staff(async () => {
      await delay(700)
      const at = now()
      // MOCK: the statement now has the transfers entered by hand, and once — two new ones
      const late = db.money.operations.filter((o) => o.manual && o.externalId === o.id).map((o): BankOperation => ({ ...o, id: `${o.id}-b`, externalId: `REF-${o.id}`, purpose: `Оплата, док. № ${o.documentNo}`, manual: undefined, allocations: [], refunds: [] }))
      const open = (o: BankOperation) => !switchedOff(o.bank)
      if (switchedOff('privat') && switchedOff('mono')) return error(409, 'Виписки банків вимкнено')
      const r = store.loadOperations(db, [...late, ...db.money.incoming].filter(open), at)
      // a statement that is off gives its operations once it is on again
      db.money.incoming = db.money.incoming.filter((o) => !open(o))
      saveDb()
      return HttpResponse.json(r)
    }),
  ),
  http.get(`${API}/bank/operations/:id`, onOperation((o) => HttpResponse.json(operationView(o)))),
  http.post(
    `${API}/bank/operations/:id/allocate`,
    onOperation(async (o, { request, user }) => done(store.allocate(db, o, ((await request.json()) as { items: Array<{ id: string; amount: number }> }).items, now(), me(user)), operationView)),
  ),
  http.post(
    `${API}/bank/operations/:id/unallocate`,
    onOperation(async (o, { request, user }) => done(store.unallocate(db, o, ((await request.json()) as { reason: string }).reason, now(), me(user)), operationView)),
  ),
  http.post(
    `${API}/bank/operations/:id/refund`,
    onOperation(async (o, { request, user }) => done(store.refundOperation(o, (await request.json()) as { amount: number; iban: string; purpose: string; reason: string }, now(), me(user)), operationView)),
  ),

  // -------------------------------------------------------------- settings
  http.get(`${API}/payment-settings`, admin(() => HttpResponse.json(db.money.settings))),
  http.put(
    `${API}/payment-settings`,
    admin(async ({ request }) => {
      const b = (await request.json()) as MoneyRules
      if (b.closeShift && !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.closeAt)) return error(422, 'Вкажіть час закриття зміни')
      if (!(b.pollMinutes >= 1 && b.pollMinutes <= 60)) return error(422, 'Оновлювати виписку можна кожні 1–60 хв')
      db.money.settings.rules = b
      saveDb()
      return HttpResponse.json(db.money.settings)
    }),
  ),
  http.post(`${API}/payment-settings/:companyId/:service/check`, admin(async (c) => onService(c, async (at) => {
    await delay(500)
    return HttpResponse.json(probe(at.read(), (await c.request.json()) as NewConnection))
  }))),
  http.post(`${API}/payment-settings/:companyId/:service/accounts`, admin(async (c) => onService(c, async ({ companyId, read }) => {
    await delay(500)
    const e = probe(read(), (await c.request.json()) as NewConnection)
    if (!e.ok) return error(422, e.text)
    const own = byPreference(db.ownCompanies.find((x) => x.id === companyId)!.accounts)
    // MOCK: the bank knows the accounts of the card of the company
    return HttpResponse.json({ accounts: own.map((a) => ({ id: linkId(a), iban: a.iban, currency: currencyOf(a), balance: 20_000 })) })
  }))),
  http.put(`${API}/payment-settings/:companyId/:service`, admin(async (c) => onService(c, async ({ companyId, service, read, write }) => {
    const b = (await c.request.json()) as NewConnection
    const was = read()
    const e = probe(was, b)
    if (!e.ok) return error(422, e.text)
    if (isAcquiring(service) && (!b.account || store.connection(db, companyId, b.account).state === 'off')) return error(422, 'Виберіть рахунок для виплат')
    const links = b.accounts ? byPreference(db.ownCompanies.find((x) => x.id === companyId)!.accounts).filter((a) => b.accounts!.includes(linkId(a))).map((a) => ({ id: linkId(a), iban: a.iban, currency: currencyOf(a) })) : undefined
    if (links && !links.length) return error(422, 'Вкажіть рахунок')
    const name = links ? [...new Set(links.map((a) => a.iban.slice(-4)))].join(', ') : b.name.trim()
    write({ accounts: links, state: 'on', keyEnd: b.key ? b.key.slice(-4) : was.keyEnd, name, test: b.test, account: isAcquiring(service) ? b.account : null, from: b.from, error: null })
    saveDb()
    return HttpResponse.json(db.money.settings)
  }))),
  http.delete(`${API}/payment-settings/:companyId/:service`, admin((c) => onService(c, ({ companyId, service, branchId, write }) => {
    if (service === 'prro' && store.openShift(db, { companyId, branchId })) return error(409, 'Спершу закрийте зміну')
    const tied = (['liqpay', 'monopay'] as const).find((s) => store.connection(db, companyId, s).account === service)
    if (tied) return error(409, `На рахунок ${BANK_LABEL[service as BankId]} приходять виплати ${SERVICE_LABEL[tied]}`)
    write(null)
    saveDb()
    return HttpResponse.json(db.money.settings)
  }))),
]

const linkId = (a: CompanyAccount) => `${a.iban}:${currencyOf(a)}`

interface ServiceAt {
  companyId: string
  service: ServiceId
  /** only a cash register belongs to a branch */
  branchId: string
  read: () => Connection
  write: (c: Connection | null) => void
}
function onService({ params, url }: Ctx, f: (at: ServiceAt) => Response | Promise<Response>) {
  const c = db.ownCompanies.find((x) => x.id === params.companyId)
  const service = c && servicesOf(c).find((s) => s === params.service)
  const branchId = url.searchParams.get('branchId') ?? db.branches[0].id
  if (!c || !service || !db.branches.some((b) => b.id === branchId)) return error(404, 'Підключення не знайдено')
  const { settings } = db.money
  const at = { companyId: c.id, service, branchId }
  if (service === 'prro') {
    const key = registerKey(at)
    return f({ ...at, read: () => store.register(db, at), write: (x) => (x ? (settings.registers[key] = x) : delete settings.registers[key]) })
  }
  const own = (settings.connections[c.id] ??= {})
  return f({ ...at, read: () => store.connection(db, c.id, service), write: (x) => (x ? (own[service] = x) : delete own[service]) })
}

/** MOCK of the check: a new key works, the old one answers what it has answered before */
function probe(was: Connection, b: NewConnection): { ok: boolean; text: string } {
  if (b.key) return b.key.trim().length >= 8 ? { ok: true, text: 'Звʼязок є' } : { ok: false, text: 'Ключ закороткий' }
  if (was.state === 'off') return { ok: false, text: 'Вкажіть ключ' }
  return was.error ? { ok: false, text: `${was.error.text}${was.error.code ? `. Код ${was.error.code}` : ''}` } : { ok: true, text: 'Звʼязок є' }
}
