import { addMinutes } from 'date-fns'
import { delay, http, HttpResponse } from 'msw'

import { companyFor, takes } from '@/features/companies/model'
import { kindOf } from '@/features/shipments/model'
import { eventOf } from '@/features/settings/model'
import { operationState } from '@/features/money/model'
import { now } from '@/lib/clock'
import { formatMoney } from '@/lib/format'
import { canAccessPath, rolesOf } from '@/lib/permissions'
import { canTransition, ORDER_STATUSES } from '@/lib/status'
import type {
  AttentionItem,
  Order,
  OrderColumnId,
  OrderStatus,
  OrderTab,
  ParticipantHit,
  PaymentMethod,
  SalesChannel,
  TableSettings,
  User,
} from '@/types'

import { ATTENTION, READY_ORDERS } from '../data/artboard'
import { NP_CITIES } from '../data/journal'
import { carriedPayment } from '../bafStore'
import { homeBranch, inBranches, foreignOrder, oneBranch, scopeOf, visibleBranches, visibleOrder } from '../branchScope'
import { db, type MockItem, saveDb } from '../db'
import { nameLayouts } from '../layoutNames'
import { startBlock } from '../contractStore'
import { paidThroughMerged } from '../mergedStore'
import { materialsToAsk } from '../stockStore'
import { preflightRows } from '../prepressStore'
import { payByStatus } from '../moneyStore'
import { missingAt, planItemsOf, productionBranch } from '../production'
import { pointsOf } from '../shipmentStore'
import { notifyNewOrder } from './notifications'
import { discountRefusal } from './office'
import { autoDoc, autoMessage } from '../outbox'
import { afterPaid, atBranch, collect, docsAfter, logDocument } from './orderDoc'
import { API, cursorPage, error, handle } from './utils'

// ---------------------------------------------------------------- filters

interface Filters {
  from: string | null
  to: string | null
  statuses: OrderStatus[]
  participants: Array<{ role: string; id: string }>
  noExecutor: boolean
  channels: SalesChannel[]
  payment: 'all' | 'paid' | 'unpaid' | 'refunded'
  branch: string | null
  production: string | null
}

/** a line of a directory has what is searched for */
const found = (line: string, url: URL) => line.toLowerCase().includes((url.searchParams.get('q') ?? '').toLowerCase())
const list = (url: URL, key: string) => (url.searchParams.get(key) ?? '').split(',').filter(Boolean)

/** a branch that is gone filters nothing */
const branchParam = (url: URL, key: string) => db.branches.find((b) => b.id === url.searchParams.get(key))?.id ?? null

function parseFilters(url: URL): Filters {
  return {
    // the samples keep no day of the payment: the day of the order stands for it
    from: url.searchParams.get('from') ?? url.searchParams.get('paid_from'),
    to: url.searchParams.get('to') ?? url.searchParams.get('paid_to'),
    statuses: list(url, 'status') as OrderStatus[],
    participants: list(url, 'participants').map((p) => {
      const [role, id] = p.split(':')
      return { role, id }
    }),
    noExecutor: url.searchParams.get('no_executor') === 'true',
    channels: list(url, 'channel') as SalesChannel[],
    payment: (url.searchParams.get('payment') ?? 'all') as Filters['payment'],
    branch: branchParam(url, 'branch'),
    production: branchParam(url, 'production'),
  }
}

const localYmd = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function matches(o: Order, f: Filters, skip?: 'status'): boolean {
  const day = localYmd(o.created_at)
  if (f.from && day < f.from) return false
  if (f.to && day > f.to) return false
  if (skip !== 'status' && f.statuses.length && !f.statuses.includes(o.status)) return false
  if (f.channels.length && !f.channels.includes(o.channel)) return false
  if (f.branch && o.branch_id !== f.branch) return false
  if (f.production && o.production_branch_id !== f.production) return false
  if (f.payment === 'paid' && o.payment_status !== 'paid') return false
  if (f.payment === 'unpaid' && !['pending', 'failed'].includes(o.payment_status)) return false
  if (f.payment === 'refunded' && o.payment_status !== 'refunded') return false
  // participants: OR inside one role, AND between roles
  const byRole = new Map<string, string[]>()
  for (const p of f.participants) byRole.set(p.role, [...(byRole.get(p.role) ?? []), p.id])
  for (const [role, ids] of byRole) {
    if (role === 'client' && !ids.includes(o.customer_id)) return false
    if (role === 'manager' && !ids.includes(o.manager_id ?? '')) return false
    if (role === 'exec' && !o.executor_ids.some((e) => ids.includes(e))) return false
  }
  if (f.noExecutor && o.executor_ids.length) return false
  return true
}

const isNew = (o: Order) => !o.manager_id
/** the orders of the branches of the request */
const ordersIn = (ctx: Parameters<typeof scopeOf>[0]) => {
  const ids = scopeOf(ctx)
  return db.orders.filter((o) => inBranches(o, ids))
}

/** Default user tab on the artboards (Orders-Tab-Add): «У виробництві» — 4 production states. */
export const DEFAULT_ORDER_TABS: OrderTab[] = [{ id: 'tab-production', name: 'У виробництві', statuses: ['execution', 'printing', 'printed', 'postprint'], show_count: true, order: 0 }]
const userTabs = (userId: string) => db.orderTabs[userId] ?? DEFAULT_ORDER_TABS

/**
 * Orders of a journal tab under the sidebar filters (Orders-Tab-*): «pending» — unaccepted client
 * orders, the status filter does not apply; «all» — accepted, statuses from the filter; a user tab —
 * accepted, statuses = the tab's states.
 */
function tabOrders(ctx: Parameters<typeof scopeOf>[0], skip?: 'status') {
  const { url, user } = ctx
  const orders = ordersIn(ctx)
  const f = parseFilters(url)
  const tab = url.searchParams.get('tab') ?? 'all'
  if (tab === 'pending') return { items: orders.filter((o) => isNew(o) && matches(o, { ...f, statuses: [] })), statuses: [] as OrderStatus[] }
  const custom = tab !== 'all' ? userTabs(user.id).find((t) => t.id === tab) : undefined
  const statuses = custom ? custom.statuses : f.statuses
  const over = url.searchParams.get('statuses_override')
  const st = over !== null ? (over.split(',').filter(Boolean) as OrderStatus[]) : statuses
  return { items: orders.filter((o) => !isNew(o) && matches(o, { ...f, statuses: st }, skip)), statuses: st }
}

function sortOrders(items: Order[], sort: string): Order[] {
  const by = {
    created_desc: (a: Order, b: Order) => b.created_at.localeCompare(a.created_at),
    created_asc: (a: Order, b: Order) => a.created_at.localeCompare(b.created_at),
    deadline_asc: (a: Order, b: Order) => (a.finish_at ?? '').localeCompare(b.finish_at ?? ''),
    deadline_desc: (a: Order, b: Order) => (b.finish_at ?? '').localeCompare(a.finish_at ?? ''),
  }[sort] ?? ((a: Order, b: Order) => b.created_at.localeCompare(a.created_at))
  return [...items].sort(by)
}

function findOrder(ref: string): Order | undefined {
  return db.orders.find((o) => o.id === ref || o.number === ref)
}

// ---------------------------------------------------------------- table settings

const DEFAULT_COLUMNS: OrderColumnId[] = ['payment', 'number', 'client', 'sum', 'status', 'delivery', 'deadline', 'manager', 'executor', 'channel']
const HIDDEN_BY_DEFAULT: OrderColumnId[] = ['manager', 'executor', 'channel']

export function defaultTableSettings(): TableSettings {
  return { columns: DEFAULT_COLUMNS.map((id, order) => ({ id, order, visible: !HIDDEN_BY_DEFAULT.includes(id) })) }
}

// ---------------------------------------------------------------- order factory

const nextW = () => Math.max(...db.orders.filter((o) => o.source === 'W').map((o) => o.order_number_id)) + 1
const nextO = () => Math.max(...db.orders.filter((o) => o.source === 'O').map((o) => o.order_number_id)) + 1

const SITE_PRODUCTS = ['Наліпки круглі Ø 50 мм · 500 шт', 'Візитки 90 × 50 мм · 200 шт', 'Листівки А6 · 300 шт', 'Постер А2 · 3 шт', 'Наліпки на аркушах А4 · 40 арк.', 'Буклет А4 → А5 · 500 шт']

/** New site order without a manager (simulation of `orders.created`). */
export function createSiteOrder(): Order {
  const n = now()
  const client = db.clients[Math.floor(Math.random() * db.clients.length)]
  const num = nextW()
  const deadline = addMinutes(n, (2 + Math.floor(Math.random() * 4)) * 24 * 60)
  deadline.setHours(18, 0, 0, 0)
  const o: Order = {
    ...db.orders[0],
    id: crypto.randomUUID(),
    order_number_id: num,
    source: 'W',
    number: `W-${String(num).padStart(4, '0')}`,
    customer_id: client.id,
    customer_name: client.name,
    contact_name: client.contacts[0]?.name ?? '',
    status: 'pending',
    payment_status: 'pending',
    payment_method: 'liqpay',
    total_price: (Math.round((300 + Math.random() * 6000) / 10) * 10).toFixed(2),
    manager_id: null,
    manager_name: null,
    branch_id: db.branches[0].id,
    production_branch_id: db.branches[0].id,
    executor_ids: [],
    executor_names: [],
    channel: Math.random() > 0.4 ? 'site' : 'telegram',
    summary: SITE_PRODUCTS[Math.floor(Math.random() * SITE_PRODUCTS.length)],
    delivery: { type: 'np', ttn: null, city: NP_CITIES[Math.floor(Math.random() * 4)], point: `відд. №${1 + Math.floor(Math.random() * 40)}` },
    finish_at: deadline.toISOString(),
    deadline_has_time: false,
    created_at: n.toISOString(),
    done_at: null,
    is_reprint: false,
    is_urgent: false,
    preflight_warning: null,
    vchasno: false,
  }
  db.orders.unshift(o)
  notifyNewOrder(o.number, o.customer_name)
  saveDb()
  return o
}

// ---------------------------------------------------------------- handlers

/** widgets with ready rows: only of the orders of these branches */
function inScope<T extends { order_number: string }>(ctx: Parameters<typeof scopeOf>[0], rows: T[]): T[] {
  const numbers = new Set(ordersIn(ctx).map((o) => o.number))
  // an order the seed does not have belongs to the first branch
  return rows.filter((r) => numbers.has(r.order_number) || (!findOrder(r.order_number) && scopeOf(ctx).includes(db.branches[0].id)))
}

/** errors of layouts and money nobody knows the order of, as they are now */
function attentionOf(ctx: Parameters<typeof scopeOf>[0]): AttentionItem[] {
  const { role } = ctx.user.role
  const ids = scopeOf(ctx)
  const layouts: AttentionItem[] =
    role === 'postpress'
      ? []
      : preflightRows((o) => ids.includes(o.production_branch_id))
          .filter((r) => r.state === 'error' && r.open)
          .map((r) => {
            const o = db.orders.find((x) => x.number === r.order)!
            return { order_id: o.id, order_number: o.number, customer_name: r.client, status: o.status, reason_kind: 'preflight', severity: 'error', reason: `Помилка макета · виріб ${r.id.slice(o.number.length + 1)}`, link: `/preflight/${r.id}` }
          })
  const money: AttentionItem[] =
    (role === 'admin' || role === 'manager') && canAccessPath(role, '/bank')
      ? db.money.operations
          .filter((o) => operationState(o) === 'new')
          .sort((a, b) => b.at.localeCompare(a.at))
          .map((o) => ({ order_id: o.id, order_number: '', customer_name: o.party, status: null, reason_kind: 'payment', severity: 'warning', reason: `Нерозпізнана оплата ${formatMoney(o.amount)}`, link: `/bank/${o.id}` }))
      : []
  return [...layouts, ...money]
}

/** colleagues of the branches the person sees */
const isColleague = (id: string, user: User) => {
  const e = db.employees.find((x) => x.id === id)
  return !e || [e.branchId, ...e.extraBranchIds].some((b) => visibleBranches(user).includes(b))
}

function participantsSearch(q: string, scope: string, user: User): ParticipantHit[] {
  const s = q.toLowerCase()
  const hits: ParticipantHit[] = []
  if (scope === 'all' || scope === 'client') {
    hits.push(
      ...db.clients
        .filter((c) => [c.name, c.edrpou ?? '', ...c.contacts.flatMap((x) => [x.name, x.phone ?? '', x.email ?? ''])].some((v) => v.toLowerCase().includes(s)))
        .slice(0, 8)
        .map((c) => ({ id: c.id, role: 'client' as const, name: c.name, sub: `${c.contacts[0]?.name ?? ''} · ${c.orders_count} замовлень` })),
    )
  }
  for (const role of ['manager', 'exec'] as const) {
    if (scope !== 'all' && scope !== role) continue
    hits.push(
      ...db.staff
        .filter((x) => x.role === role && x.name.toLowerCase().includes(s) && isColleague(x.id, user))
        .slice(0, 8)
        .map((x) => ({ id: x.id, role, name: x.name, sub: x.title })),
    )
  }
  return hits
}

function staffForUser(u: User) {
  return db.staff.find((s) => s.id === u.id) ?? { id: u.id, name: `${u.name} ${u.lastname ?? ''}`.trim(), role: 'manager' as const, title: 'Адміністратор' }
}

interface CreateOrderBody {
  /** the customer — a contact (person) */
  contact_id: string
  /** payer company; null = the contact pays personally */
  payer_company_id: string | null
  payment_method: PaymentMethod
  organization_id?: string
  delivery: Order['delivery']
  deadline: string
  deadline_has_time?: boolean
  channel: SalesChannel
  urgent: boolean
  as_quote?: boolean
  /** the discount of the whole order, ₴; the lines have their own */
  discount?: number
  /** made from an old order (/baf/orders) */
  baf_order_id?: string
  items: Array<Omit<MockItem, 'id'>>
  /** who hands it over and who makes it; missing — the branch of the manager */
  branch_id?: string
  production_branch_id?: string
}

/** an unpaid order starts only under a contract and within its limit */
function startStopped(user: User, o: Order, to: OrderStatus) {
  const block = to === 'execution' ? startBlock(db, o, now()) : null
  return block !== null && !(block.adminMay && user.role.role === 'admin')
}
/** orders of a super-order become paid only through its invoice */
/** an order on the press is cancelled one by one: the stock asks how much material is gone */
const canMove = (user: User, o: Order, to: OrderStatus) => canTransition(rolesOf(user), o.status, to) && !(to === 'paid' && paidThroughMerged(db, o)) && !(to === 'canceled' && materialsToAsk(o).length) && !startStopped(user, o, to)

export const orderHandlers = [
  // «Потребують уваги»: overdue in paid/execution/printing + preflight errors + unknown payments + unpaid
  http.get(`${API}/dashboard/attention`, handle((ctx) => {
    // the preflight row of the artboard only gives its order an id: the real errors come from «Префлайт»
    const items = [...inScope(ctx, ATTENTION.filter((a) => a.reason_kind !== 'preflight')), ...attentionOf(ctx)]
    items.sort((a, b) => Number(a.severity !== 'error') - Number(b.severity !== 'error') || Number(a.reason_kind !== 'payment') - Number(b.reason_kind !== 'payment'))
    return HttpResponse.json({ total: items.length, items: items.slice(0, 50) })
  })),

  // «Готові до видачі» (Orders widget)
  http.get(
    `${API}/orders/ready-for-pickup`,
    handle((ctx) => {
      if (ctx.user.role.role === 'prepress' || ctx.user.role.role === 'postpress') return error(403, 'Недоступно для ролі')
      const items = inScope(ctx, READY_ORDERS)
      return HttpResponse.json({ total: items.length, items })
    }),
  ),

  // Tab counter (Orders-Tab-*): orders of `tab` under the sidebar filters; `statuses_override` — preview in «Нова вкладка»
  http.get(`${API}/orders/count`, handle((ctx) => HttpResponse.json({ count: tabOrders(ctx).items.length }))),

  // Faceted counts: status counts under all OTHER filters + total under all filters
  http.get(
    `${API}/orders/facets`,
    handle((ctx) => {
      const { items: base, statuses } = tabOrders(ctx, 'status')
      const status = Object.fromEntries(ORDER_STATUSES.map((s) => [s, base.filter((o) => o.status === s).length]))
      return HttpResponse.json({ status, total: base.filter((o) => !statuses.length || statuses.includes(o.status)).length })
    }),
  ),

  http.get(
    `${API}/orders/transitions`,
    handle(({ url, user }) => {
      const ids = list(url, 'ids')
      const sel = db.orders.filter((o) => ids.includes(o.id) && visibleOrder(o, user))
      return HttpResponse.json(
        ORDER_STATUSES.map((status) => ({ status, allowed: sel.filter((o) => canMove(user, o, status)).map((o) => o.id) })),
      )
    }),
  ),

  http.get(
    `${API}/orders/participants/search`,
    handle(({ url, user }) => {
      const q = (url.searchParams.get('q') ?? '').trim()
      if (q.length < 2) return HttpResponse.json([])
      return HttpResponse.json(participantsSearch(q, url.searchParams.get('scope') ?? 'all', user))
    }),
  ),

  http.post(
    `${API}/orders/bulk-status`,
    handle(async ({ request, user }) => {
      const { ids, status } = (await request.json()) as { ids: string[]; status: OrderStatus }
      await delay(1500 + Math.random() * 1500) // long action → busy plate
      const changed: string[] = []
      const skipped: string[] = []
      for (const o of db.orders.filter((x) => ids.includes(x.id))) {
        if (visibleOrder(o, user) && canMove(user, o, status)) {
          const from = o.status
          const confirmed = from === 'calculation' || from === 'remind'
          o.status = status
          if (confirmed) collect(o, user)
          if (status === 'paid') payByStatus(db, o, now(), { name: `${user.name} ${user.lastname ?? ''}`.trim(), manual: true })
          delete o.auto_started
          if (status === 'paid') afterPaid(o, user)
          else autoMessage(o, user, eventOf(status, o.delivery.type))
          docsAfter(o, user, from)
          changed.push(o.number)
        } else skipped.push(o.number)
      }
      saveDb()
      return HttpResponse.json({ changed, skipped })
    }),
  ),

  http.post(
    `${API}/orders/comments`,
    handle(async ({ request, user }) => {
      const { order_ids, text } = (await request.json()) as { order_ids: string[]; text: string; notify: boolean }
      if (!text?.trim()) return error(422, 'Коментар порожній')
      if (text.length > 2000) return error(422, 'До 2 000 символів')
      await delay(500)
      const at = now().toISOString()
      if (order_ids.some((id) => foreignOrder(id, user))) return error(403, 'Замовлення іншої філії можна лише переглядати')
      for (const id of order_ids) db.comments.push({ id: crypto.randomUUID(), order_id: id, author: `${user.name} ${user.lastname ?? ''}`.trim(), text, created_at: at })
      saveDb()
      return HttpResponse.json({ added: order_ids.length })
    }),
  ),

  // Journal. group=new → all unaccepted site orders; otherwise accepted ones with filters, sort, paging.
  ...[`${API}/orders/`, `${API}/orders`].map((path) => http.get(
    path,
    handle((ctx) => {
      const { url } = ctx
      if (url.searchParams.get('group') === 'new') {
        const items = sortOrders(ordersIn(ctx).filter(isNew), 'created_desc')
        return HttpResponse.json({ total: items.length, items })
      }
      const items = sortOrders(tabOrders(ctx).items, url.searchParams.get('sort') ?? 'created_desc')
      return HttpResponse.json({ ...cursorPage(url, items), all_total: ordersIn(ctx).filter((o) => !isNew(o)).length })
    }),
  )),

  http.post(
    `${API}/orders/:ref/accept`,
    handle(({ params, user }) => {
      const o = findOrder(String(params.ref))
      if (!o) return error(404, 'Замовлення не знайдено')
      const me = staffForUser(user)
      o.manager_id = me.id
      o.manager_name = me.name
      // paid on the site before a manager has seen it
      if (o.status === 'paid') afterPaid(o, user)
      autoDoc(o, user, 'invoice')
      saveDb()
      return HttpResponse.json(o)
    }),
  ),



  http.post(
    `${API}/orders`,
    handle(async ({ request, url, user }) => {
      const b = (await request.json()) as CreateOrderBody
      const contact = db.contacts.find((c) => c.id === b.contact_id)
      if (!contact) return error(422, 'Контакт не знайдено')
      const payer = b.payer_company_id ? db.clientCompanies.find((c) => c.id === b.payer_company_id) : null
      if (!b.items?.length) return error(422, 'Додайте хоча б один виріб')
      const seller = db.ownCompanies.find((c) => c.id === b.organization_id) ?? companyFor(db.ownCompanies, undefined, b.payment_method)
      if (!seller || !takes(seller, b.payment_method)) return error(422, 'Ця організація приймає лише оплату на рахунок')
      const old = b.baf_order_id ? db.bafOrders.find((x) => x.id === b.baf_order_id) : undefined
      if (b.baf_order_id && !old) return error(404, 'Замовлення BAF не знайдено')
      const twin = old?.orderId ? db.orders.find((x) => x.id === old.orderId) : undefined
      if (twin) return error(409, `Замовлення BAF ${old!.number} вже перетворено: ${twin.number}`)
      const net = b.items.reduce((s, i) => s + i.price - (i.discount ?? 0), 0) - (b.discount ?? 0)
      // the price agreed in BAF is not a discount of the manager
      const refusal = discountRefusal(user, b.items, old && net >= old.total ? 0 : (b.discount ?? 0))
      if (refusal) return error(422, refusal)
      await delay(400)
      const me = staffForUser(user)
      const num = nextO()
      const sum = b.items.reduce((s, i) => s + i.price - (i.discount ?? 0), 0)
      const total = Math.max(0, sum - (b.discount ?? 0))
      const branch = b.branch_id ?? oneBranch({ request, url, user }) ?? homeBranch(user)
      const paid = old ? carriedPayment(old) : 0
      const covered = paid > 0 && paid >= total
      const settled = covered && !b.as_quote
      if (!db.branches.some((x) => x.id === branch)) return error(422, 'Виберіть філію')
      const plan = planItemsOf(b.items)
      const made = b.production_branch_id ?? productionBranch(branch, plan)
      const lacks = b.production_branch_id ? missingAt(made, plan) : []
      if (lacks.length) return error(422, `Філія не може виготовити замовлення, немає обладнання: ${lacks.join(', ')}`)
      const o: Order = {
        ...db.orders[0],
        branch_id: branch,
        production_branch_id: made,
        baf: old ? { id: old.id, number: old.number, paid, method: old.method, discount: b.discount ?? 0 } : null,
        company_id: seller.id,
        id: crypto.randomUUID(),
        order_number_id: num,
        source: 'O',
        number: `O-${String(num).padStart(4, '0')}`,
        customer_id: payer?.id ?? contact.id,
        customer_name: payer?.name ?? contact.name,
        contact_name: payer ? contact.name : 'приватна особа',
        contact_id: contact.id,
        payer_company_id: payer?.id ?? null,
        status: b.as_quote ? 'calculation' : settled ? 'paid' : 'pending',
        payment_status: covered ? 'paid' : 'pending',
        payment_method: b.payment_method,
        total_price: total.toFixed(2),
        manager_id: me.id,
        manager_name: me.name,
        executor_ids: [],
        executor_names: [],
        channel: b.channel,
        summary: b.items.map((i) => `${i.name} · ${i.qty} ${i.unit}`).join('; '),
        delivery: atBranch(b.delivery, branch),
        finish_at: b.deadline,
        deadline_has_time: b.deadline_has_time ?? true,
        created_at: now().toISOString(),
        done_at: null,
        super_order_id: null,
        is_reprint: false,
        is_urgent: b.urgent,
        preflight_warning: null,
        vchasno: Boolean(payer?.edo),
      }
      db.orders.unshift(o)
      collect(o, user)
      if (old) {
        old.orderId = o.id
        logDocument(o, user, `Створено із замовлення BAF ${old.number}`)
        if (b.discount) logDocument(o, user, `Знижка ${formatMoney(b.discount)} · Ціна з BAF`)
        if (paid) logDocument(o, user, `Зараховано оплату з BAF · ${formatMoney(paid)} · без чека`)
      }
      db.items[o.id] = nameLayouts(o.number, b.items.map((i) => ({ ...i, id: crypto.randomUUID() })))
      contact.ordersCount++
      contact.ordersSum += total
      contact.lastOrderAt = o.created_at
      if (payer) {
        payer.ordersCount++
        payer.ordersSum += total
        payer.lastOrderAt = o.created_at
      }
      if (o.status === 'paid') afterPaid(o, user)
      autoDoc(o, user, 'invoice')
      saveDb()
      return HttpResponse.json(o, { status: 201 })
    }),
  ),

  // ---- table settings ----
  // User tabs of the orders journal
  http.get(`${API}/users/me/order-tabs`, handle(({ user }) => HttpResponse.json(userTabs(user.id)))),
  http.put(
    `${API}/users/me/order-tabs`,
    handle(async ({ request, user }) => {
      const body = (await request.json()) as OrderTab[]
      if (body.length > 6) return error(422, 'Не більше 6 користувацьких вкладок')
      if (body.some((t) => !t.name.trim() || t.name.length > 24)) return error(422, 'Назва вкладки — від 1 до 24 символів')
      db.orderTabs[user.id] = body.map((t, i) => ({ ...t, name: t.name.trim(), order: i }))
      saveDb()
      return HttpResponse.json(db.orderTabs[user.id])
    }),
  ),

  http.get(`${API}/users/me/table-settings/orders`, handle(({ user }) => HttpResponse.json(db.tableSettings[user.id] ?? defaultTableSettings()))),
  http.put(
    `${API}/users/me/table-settings/orders`,
    handle(async ({ request, user }) => {
      const body = (await request.json()) as TableSettings
      db.tableSettings[user.id] = body
      saveDb()
      return HttpResponse.json(body)
    }),
  ),
  http.delete(
    `${API}/users/me/table-settings/orders`,
    handle(({ user }) => {
      delete db.tableSettings[user.id]
      saveDb()
      return HttpResponse.json(defaultTableSettings())
    }),
  ),

  // ---- references ----
  http.get(`${API}/references/delivery-types`, handle(() => HttpResponse.json([
    { id: 'pickup', name: 'Самовивіз' },
    { id: 'np', name: 'Нова Пошта' },
    { id: 'taxi', name: 'Таксі' },
  ]))),
  http.get(`${API}/references/payment-types`, handle(() => HttpResponse.json([
    { id: 'cash', name: 'Готівка', sub: 'каса філії' },
    { id: 'card', name: 'Термінал', sub: 'monobank на телефоні' },
    { id: 'liqpay', name: 'LiqPay', sub: 'посилання / картка' },
    { id: 'monopay', name: 'Monopay', sub: 'посилання / QR' },
    { id: 'bank', name: 'Безготівка', sub: 'рахунок-фактура' },
  ]))),
  http.get(
    `${API}/references/np-cities`,
    handle(({ url }) => {
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      // `text` — the towns of a pasted text: the page finds them itself in a short list
      return HttpResponse.json(NP_CITIES.filter((c) => c.toLowerCase().includes(q)).map((c) => ({ id: c, name: c })))
    }),
  ),
  http.get(
    `${API}/references/np-warehouses`,
    handle(({ url }) => {
      const city = url.searchParams.get('city') ?? ''
      return HttpResponse.json(pointsOf(city).filter((w) => found(w, url) && (!url.searchParams.get('kind') || kindOf(w) === url.searchParams.get('kind'))).map((w) => ({ id: w, name: w })))
    }),
  ),
  http.get(
    `${API}/references/np-streets`,
    handle(({ url }) => HttpResponse.json(['вул. Велика Васильківська', 'вул. Шевченка', 'вул. Грушевського', 'вул. Соборна', 'просп. Незалежності', 'вул. Лесі Українки'].filter((s) => found(s, url)).map((s) => ({ id: s, name: s })))),
  ),
]
