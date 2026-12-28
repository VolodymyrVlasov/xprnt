/** Orders of several branches over the mock server: what is served, what is only shown, who makes an order. */
import { getResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Order } from '@/types'
import type { OrderDoc } from '@/types/orderDoc'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 })
vi.stubGlobal('sessionStorage', localStorage)
vi.stubGlobal('location', new URL('http://localhost'))

const { db: store, resetDb, userByRole, findUser } = await import('../db').then((m) => ({ db: m, resetDb: m.resetDb, userByRole: m.userByRole, findUser: m.findUser }))
const { addDemoBranch, DEMO_BRANCH_ID, DEMO_MANAGER_ID, removeDemoBranch } = await import('../demoBranch')
const { handlers } = await import('../handlers')
const { makeToken } = await import('../handlers/utils')
const { missingAt, planItemsOf } = await import('../production')
const { orderItemsOf } = await import('../handlers/orderDoc')

type User = ReturnType<typeof userByRole>
async function call<T>(user: User, path: string, body?: unknown, method = body ? 'POST' : 'GET', branch?: string): Promise<{ status: number; data: T }> {
  const r = await getResponse(handlers, new Request(`http://localhost/api/v1${path}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { Authorization: `Bearer ${makeToken(user.id)}`, ...(branch && { 'X-Branch-Id': branch }) } }))
  return { status: r!.status, data: (await r!.json()) as T }
}
type Page = { total: number; items: Order[] }
const manager = () => findUser(DEMO_MANAGER_ID)!
const orders = () => store.db.orders

beforeEach(() => {
  resetDb()
  removeDemoBranch()
  addDemoBranch()
  // «Свої»: a manager who sees one branch; by default managers see all of them
  store.db.permissions = { 'branches_all:manager': false }
})

describe('orders by branches', () => {
  it('the journal has the orders the branch hands over or makes', async () => {
    const all = await call<Page>(userByRole('admin'), '/orders?limit=500')
    const own = await call<Page>(manager(), '/orders?limit=500')
    const chosen = await call<Page>(userByRole('admin'), '/orders?limit=500', undefined, 'GET', DEMO_BRANCH_ID)
    expect(own.data.total).toBeGreaterThan(0)
    expect(own.data.total).toBeLessThan(all.data.total)
    expect(own.data.items.every((o) => o.branch_id === DEMO_BRANCH_ID || o.production_branch_id === DEMO_BRANCH_ID)).toBe(true)
    expect(chosen.data.items.map((o) => o.id)).toEqual(own.data.items.map((o) => o.id))
  })

  it('by default a manager sees every branch, filters them and says who makes an order', async () => {
    store.db.permissions = {}
    const all = (await call<Page>(manager(), '/orders?limit=500')).data
    expect(all.total).toBe((await call<Page>(userByRole('admin'), '/orders?limit=500')).data.total)
    const made = (await call<Page>(manager(), '/orders?limit=500&production=podil')).data
    const both = (await call<Page>(manager(), `/orders?limit=500&production=podil&branch=${DEMO_BRANCH_ID}`)).data
    expect(made.items.every((o) => o.production_branch_id === 'podil')).toBe(true)
    expect([both.total > 0, both.total < made.total, made.total < all.total]).toEqual([true, true, true])
    expect(both.items.every((o) => o.branch_id === DEMO_BRANCH_ID)).toBe(true)
    expect((await call<Page>(manager(), '/orders?limit=500&production=gone')).data.total).toBe(all.total)
    const o = orders().find((x) => x.branch_id === 'podil' && x.production_branch_id === 'podil' && ['paid', 'execution'].includes(x.status) && !missingAt(DEMO_BRANCH_ID, planItemsOf(orderItemsOf(x.id))).length)!
    expect((await call<OrderDoc>(manager(), `/orders/${o.number}`, { production_branch_id: DEMO_BRANCH_ID }, 'PUT')).status).toBe(200)
  })

  it('an order of another branch opens, but nothing in it changes', async () => {
    const o = orders().find((x) => x.branch_id === 'podil' && x.production_branch_id === 'podil')!
    const doc = await call<OrderDoc>(manager(), `/orders/${o.number}`)
    expect([doc.status, doc.data.view_only]).toEqual([200, true])
    const writes = await Promise.all([call(manager(), `/orders/${o.number}/comments`, { text: 'х' }), call(manager(), `/orders/${o.number}`, { is_urgent: true }, 'PUT'), call(manager(), `/orders/${o.id}/payments`, { method: 'cash', amount: 1 }), call(manager(), '/orders/comments', { order_ids: [o.id], text: 'х' })])
    expect(writes.map((w) => w.status)).toEqual([403, 403, 403, 403])
    expect((await call<OrderDoc>(userByRole('manager'), `/orders/${o.number}`)).data.view_only).toBe(false)
  })

  it('«Виготовляє» changes until the printing and only to a branch with the machines', async () => {
    const admin = userByRole('admin')
    const can = (o: Order) => !missingAt(DEMO_BRANCH_ID, planItemsOf(orderItemsOf(o.id))).length
    const here = orders().filter((o) => o.production_branch_id === 'podil')
    const early = here.find((o) => o.status === 'execution' && can(o)) ?? here.find((o) => o.status === 'paid' && can(o))!
    store.db.workPins[`${early.number}:0:x`] = { start: '2026-11-26T10:00' }
    const moved = await call<OrderDoc>(admin, `/orders/${early.number}`, { production_branch_id: DEMO_BRANCH_ID }, 'PUT')
    expect([moved.status, moved.data.production_branch_id, Object.keys(store.db.workPins)]).toEqual([200, DEMO_BRANCH_ID, []])
    const late = here.find((o) => o.status === 'printing')!
    expect((await call(admin, `/orders/${late.number}`, { production_branch_id: DEMO_BRANCH_ID }, 'PUT')).status).toBe(409)
    const unable = here.find((o) => ['calculation', 'pending', 'paid', 'execution'].includes(o.status) && !can(o))
    if (unable) expect((await call<{ detail: string }>(admin, `/orders/${unable.number}`, { production_branch_id: DEMO_BRANCH_ID }, 'PUT')).data.detail).toContain('Немає обладнання')
  })

  it('«Приймає й видає»: the pickup point follows, an order with a receipt stays', async () => {
    const admin = userByRole('admin')
    const o = orders().find((x) => x.branch_id === 'podil' && x.status === 'pending' && x.manager_id && !x.delivery.ttn)!
    o.delivery = { type: 'pickup', ttn: null, city: 'Київ', point: 'Поділ' }
    const r = await call<OrderDoc>(admin, `/orders/${o.number}`, { branch_id: DEMO_BRANCH_ID }, 'PUT')
    expect([r.status, r.data.branch_id, r.data.delivery.point]).toEqual([200, DEMO_BRANCH_ID, 'Оболонь'])
    const receipt = store.db.money.receipts[0]
    store.db.money.receipts.push({ ...receipt, id: 'x', orderId: o.id })
    expect((await call(admin, `/orders/${o.number}`, { branch_id: 'podil' }, 'PUT')).status).toBe(409)
  })

  it('the income of the branches adds up to the whole', async () => {
    const admin = userByRole('admin')
    const get = async (branch: string) => (await call<{ total: { revenue: number } }>(admin, '/analytics/finance?from=2026-11-01&to=2026-11-25', undefined, 'GET', branch)).data.total.revenue
    const [all, a, b] = [await get('all'), await get('podil'), await get(DEMO_BRANCH_ID)]
    expect(b).toBeGreaterThan(0)
    expect(Math.abs(all - a - b)).toBeLessThanOrEqual(1)
  })
})

describe('registers by branches', () => {
  it('every branch has its own drawer, a receipt goes to the branch of the order', async () => {
    const o = orders().find((x) => x.branch_id === DEMO_BRANCH_ID && x.status === 'pending' && x.payment_status === 'pending' && !x.super_order_id && store.db.ownCompanies.find((c) => c.id === x.company_id)?.retail)!
    const drawers = async () => (await call<Array<{ companyId: string; branchId: string; drawer: number }>>(userByRole('admin'), '/fiscal/shifts')).data
    const before = await drawers()
    expect(before).toHaveLength(4)
    const amount = Number(o.total_price)
    expect((await call(manager(), `/orders/${o.number}/payments`, { key: 'k', method: 'cash', amount, receipt: true })).status).toBe(201)
    const after = await drawers()
    const changed = after.filter((d, i) => d.drawer !== before[i].drawer)
    expect(changed.map((d) => [d.branchId, d.companyId, d.drawer])).toEqual([[DEMO_BRANCH_ID, o.company_id, amount]])
    // the other manager does not see this receipt
    expect((await call<Page>(userByRole('manager'), '/fiscal/receipts')).data.items.some((r) => (r as unknown as { orderId: string }).orderId === o.id)).toBe(false)
    removeDemoBranch()
    expect([...store.db.money.receipts, ...store.db.money.shifts].every((x) => x.branchId === 'podil')).toBe(true)
  })
})
