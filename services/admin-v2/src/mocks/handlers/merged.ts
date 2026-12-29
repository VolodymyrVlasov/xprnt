import { endOfDay } from 'date-fns'
import { delay, http, HttpResponse } from 'msw'

import type { MergedChannel, MergedFacets, MergedPayMethod, MergedRow, MergedRule, MergedState, SuperOrder } from '@/features/merged/types'
import { MERGED_STATES } from '@/features/merged/model'
import { shortName } from '@/features/companies/model'
import { now } from '@/lib/clock'
import type { User } from '@/types'

import { db, saveDb } from '../db'
import * as store from '../mergedStore'
import { canTake, nextPaymentNo, wayOn } from '../moneyStore'
import { afterPaid, logMerged } from './orderDoc'
import { API, cursorPage, dateParam, error, handle } from './utils'

// «Зведені замовлення» (docs/admin-design/specs/29-merged-orders.md). Mock contract, ours until order-service has one.

const S = `${API}/super-orders`
type Ctx = Parameters<Parameters<typeof handle>[0]>[0]

const nameOf = (u: User) => `${u.name} ${u.lastname ?? ''}`.trim()

/** admin and manager only */
const staff = (resolver: (ctx: Ctx) => Response | Promise<Response>) =>
  handle((ctx) => (ctx.user.role.role === 'admin' || ctx.user.role.role === 'manager' ? resolver(ctx) : error(403, 'Немає доступу до зведених замовлень')))

const onDoc = (resolver: (s: SuperOrder, ctx: Ctx) => Response | Promise<Response>) =>
  staff((ctx) => {
    const s = store.find(db, decodeURIComponent(String(ctx.params.number)))
    return s ? resolver(s, ctx) : error(404, 'Зведене не знайдено')
  })

const view = (s: SuperOrder, status = 200) => HttpResponse.json(store.viewOf(db, s, now()), { status })
const done = (r: store.Result<SuperOrder>, status = 200) => {
  if (!r.ok) return error(r.status, r.detail)
  saveDb()
  return view(r.value, status)
}
const numbers = (s: SuperOrder) => db.orders.filter((o) => o.super_order_id === s.number)

const inTab = (r: MergedRow, tab: string) => (tab === 'open' ? r.state === 'open' : tab === 'due' ? r.state === 'invoiced' || r.state === 'partial' : true)

function filtered(url: URL, skipState = false) {
  const q = url.searchParams
  const text = (q.get('q') ?? '').trim().toLowerCase()
  const states = (q.get('states') ?? '').split(',').filter(Boolean) as MergedState[]
  const from = q.get('from') ? dateParam(url, 'from', now()) : null
  const to = q.get('to') ? endOfDay(dateParam(url, 'to', now())) : null
  return db.superOrders
    .map((s) => store.rowOf(db, s, now()))
    .filter(
      (r) =>
        inTab(r, q.get('tab') ?? 'all') &&
        (!text || [r.number, r.payerName, r.contactName, r.title, r.invoice?.number].some((x) => x?.toLowerCase().includes(text))) &&
        (skipState || !states.length || states.includes(r.state)) &&
        (!q.get('manager') || r.managerName === q.get('manager')) &&
        (!q.get('rule') || r.rule.kind === q.get('rule')) &&
        (!q.get('overdue') || r.overdue) &&
        (!from || new Date(r.createdAt) >= from) &&
        (!to || new Date(r.createdAt) <= to),
    )
}

function sorted(rows: MergedRow[], sort: string) {
  const dir = sort.endsWith('_asc') ? 1 : -1
  if (!sort.startsWith('due')) return rows.sort((a, b) => dir * a.createdAt.localeCompare(b.createdAt) || dir * a.number.localeCompare(b.number))
  // documents without an unpaid invoice go last whatever the direction
  const key = (r: MergedRow) => (r.due > 0 ? (r.invoice?.dueDate ?? null) : null)
  return rows.sort((a, b) => {
    const [x, y] = [key(a), key(b)]
    return x && y ? dir * x.localeCompare(y) : x ? -1 : y ? 1 : b.createdAt.localeCompare(a.createdAt)
  })
}

export const mergedHandlers = [
  http.get(S, staff(({ url }) => HttpResponse.json(cursorPage(url, sorted(filtered(url), url.searchParams.get('sort') ?? 'created_desc'))))),
  http.get(`${S}/count`, staff(({ url }) => HttpResponse.json({ count: filtered(url).length }))),
  http.get(
    `${S}/facets`,
    staff(({ url }) => {
      const rows = filtered(url, true)
      return HttpResponse.json({
        states: Object.fromEntries(MERGED_STATES.map((s) => [s, rows.filter((r) => r.state === s).length])) as MergedFacets['states'],
        managers: [...new Set(db.superOrders.map((s) => s.managerName))].sort((a, b) => a.localeCompare(b, 'uk')),
      } satisfies MergedFacets)
    }),
  ),
  // payers for the dialogs: search, or exact ids
  http.get(
    `${S}/payers`,
    staff(({ url }) => {
      const ids = url.searchParams.get('ids')
      return HttpResponse.json(store.payers(db, url.searchParams.get('q') ?? '', ids ? ids.split(',') : undefined).slice(0, 20))
    }),
  ),
  http.get(`${S}/candidates`, staff(({ url }) => HttpResponse.json(store.candidates(db, url.searchParams.get('payer') ?? '')))),

  http.post(
    S,
    staff(async ({ request, user }) => {
      const b = (await request.json()) as { payerId: string; title: string | null; managerName: string; rule?: MergedRule; orderIds: string[] }
      await delay(500)
      const r = store.create(db, b, now(), nameOf(user))
      if (r.ok) for (const o of numbers(r.value)) logMerged(o, user, `Додано у зведене ${r.value.number}`)
      return done(r, 201)
    }),
  ),

  http.get(`${S}/:number`, onDoc((s) => view(s))),
  http.get(`${S}/:number/history`, onDoc((s) => HttpResponse.json([...s.history].reverse()))),
  http.patch(
    `${S}/:number`,
    onDoc(async (s, { request, user }) => done(store.patch(s, (await request.json()) as Parameters<typeof store.patch>[1], now(), nameOf(user)))),
  ),
  http.delete(
    `${S}/:number`,
    onDoc((s, { user }) => {
      const orders = numbers(s)
      const r = store.disband(db, s)
      if (!r.ok) return error(r.status, r.detail)
      for (const o of orders) logMerged(o, user, `Зведене ${s.number} розформовано`)
      saveDb()
      return new HttpResponse(null, { status: 204 })
    }),
  ),

  http.post(
    `${S}/:number/orders`,
    onDoc(async (s, { request, user }) => {
      const { orderIds } = (await request.json()) as { orderIds: string[] }
      const r = store.addOrders(db, s, orderIds, now(), nameOf(user))
      if (r.ok) for (const o of numbers(s).filter((x) => orderIds.includes(x.id))) logMerged(o, user, `Додано у зведене ${s.number}`)
      return done(r)
    }),
  ),
  // the document without orders disappears → 204
  http.delete(
    `${S}/:number/orders/:orderId`,
    onDoc((s, { params, user }) => {
      const order = db.orders.find((o) => o.id === params.orderId)
      const r = store.removeOrder(db, s, String(params.orderId), now(), nameOf(user))
      if (!r.ok) return error(r.status, r.detail)
      if (order) logMerged(order, user, `Прибрано зі зведеного ${s.number}`)
      saveDb()
      return r.value ? view(r.value) : new HttpResponse(null, { status: 204 })
    }),
  ),

  http.post(
    `${S}/:number/invoice`,
    onDoc(async (s, { request, user }) => {
      const b = (await request.json()) as { companyId: string; date: string; dueDate: string; channels: MergedChannel[] }
      const company = db.ownCompanies.find((c) => c.id === b.companyId)
      if (!company) return error(422, 'Виберіть організацію')
      await delay(500)
      const r = store.issueInvoice(db, s, { ...b, companyName: shortName(company) }, now(), nameOf(user))
      if (r.ok) for (const o of numbers(s)) logMerged(o, user, `Рахунок ${s.invoice!.number} за зведеним ${s.number}`)
      return done(r)
    }),
  ),
  // the same number with the current sum of the orders
  http.put(`${S}/:number/invoice`, onDoc((s, { user }) => done(store.refreshInvoice(db, s, now(), nameOf(user))))),
  http.post(`${S}/:number/invoice/send`, onDoc((s, { user }) => done(store.sendInvoice(s, now(), nameOf(user))))),
  http.delete(
    `${S}/:number/invoice`,
    onDoc((s, { user }) => {
      const number = s.invoice?.number
      const r = store.cancelInvoice(s, now(), nameOf(user))
      if (r.ok) for (const o of numbers(s)) logMerged(o, user, `Скасовано рахунок ${number} за зведеним ${s.number}`)
      return done(r)
    }),
  ),

  http.post(
    `${S}/:number/payments`,
    onDoc(async (s, { request, user }) => {
      const b = (await request.json()) as { method: MergedPayMethod; amount: number; date: string }
      await delay(400)
      if (!wayOn(db, b.method)) return error(409, 'Термінал: модуль вимкнено')
      if (s.invoice && !canTake(db, s.invoice.companyId, b.method)) return error(409, 'Ця організація приймає лише оплату на рахунок')
      const at = now()
      const [y, m, d] = b.date.split('-').map(Number)
      at.setFullYear(y, m - 1, d)
      const r = store.addPayment(db, s, { ...b, at, number: b.method === 'bank' ? nextPaymentNo(db) : undefined }, now(), nameOf(user))
      if (!r.ok) return error(r.status, r.detail)
      for (const o of r.value.closed) {
        logMerged(o, user, `Оплачено через зведене ${s.number}`, 'payment')
        afterPaid(o, user)
      }
      saveDb()
      return view(s)
    }),
  ),
]
