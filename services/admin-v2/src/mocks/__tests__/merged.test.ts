import { describe, expect, it, vi } from 'vitest'

import { addWorkdays, allocate, parseAmount, periodText, ruleEnd, ruleMet } from '@/features/merged/model'
import { stateOptions } from '@/lib/status'
import type { Order } from '@/types'
import type { Company } from '@/types/clients'

import * as store from '../mergedStore'

const at = new Date(2026, 10, 25, 14, 20)
const order = (n: number, sum: number, p: Partial<Order> = {}) =>
  ({ id: `o${n}`, number: `O-000${n}`, customer_id: 'k', customer_name: 'ТОВ «К»', contact_name: 'Ірина', created_at: new Date(2026, 10, n, 10).toISOString(), total_price: sum.toFixed(2), status: 'execution', payment_status: 'pending', payment_method: 'bank', super_order_id: null, manager_name: 'Олена', finish_at: null, ...p }) as Order
const company = (id: string, billing?: object) => ({ id, name: `ТОВ «${id}»`, contract: billing ? { id: 'c', type: 'standard', number: '№ 1', date: '', terms: '', limit: 0, billing } : null, archived: false }) as unknown as Company
const make = (orders: Order[]): store.MergedDb => ({ orders, superOrders: [], superOrderNo: 0, contacts: [], members: [], clientCompanies: [company('k', { kind: 'sum', amount: 1000 }), company('x')] })
const invoice = { companyId: 's', companyName: 'S', date: '2026-11-25', dueDate: '2026-12-02', channels: [] }
const must = <T,>(r: store.Result<T>): T => {
  if (!r.ok) throw new Error(r.detail)
  return r.value
}
const setup = () => {
  const db = make([order(1, 100), order(2, 200), order(3, 300)])
  return { db, s: must(store.create(db, { payerId: 'k', title: null, managerName: 'Олена', orderIds: ['o1', 'o2', 'o3'] }, at, 'Олена')) }
}

describe('model', () => {
  it('a payment closes the orders from the oldest', () => {
    const lines = [order(3, 300), order(1, 100), order(2, 200)].map((o) => ({ id: o.id, createdAt: o.created_at, sum: Number(o.total_price) }))
    expect(allocate(lines, 250).map((x) => [x.order.id, x.amount, x.full])).toEqual([['o1', 100, true], ['o2', 150, false]])
  })
  it('condition of the invoice: sum and period', () => {
    const month = { kind: 'period', every: 'month' } as const
    expect(ruleMet({ kind: 'sum', amount: 500 }, at.toISOString(), 499, at)).toBe(false)
    expect(ruleMet({ kind: 'sum', amount: 500 }, at.toISOString(), 500, at)).toBe(true)
    expect(ruleEnd(month, at.toISOString())!.getDate()).toBe(30)
    expect(ruleMet(month, at.toISOString(), 1, at)).toBe(false)
    expect(ruleMet(month, at.toISOString(), 1, new Date(2026, 11, 1))).toBe(true)
    expect(ruleMet({ kind: 'manual' }, at.toISOString(), 1, at)).toBe(false)
  })
  it('texts and dates', () => {
    expect(periodText('2026-11-03T10:00:00', '2026-11-25T10:00:00')).toBe('03–25.11.2026')
    expect(periodText('2026-10-15T10:00:00', '2026-11-14T10:00:00')).toBe('15.10–14.11.2026')
    expect(addWorkdays(at, 5).getDate()).toBe(2)
    expect([parseAmount('20 000,50'), parseAmount('1,234'), parseAmount('')]).toEqual([20000.5, null, null])
  })
})

describe('composition', () => {
  it('an order is in one document only; quotes, canceled orders and reprints do not join', () => {
    const { db } = setup()
    db.orders.push(order(4, 10, { status: 'calculation' }), order(5, 10, { status: 'canceled' }), order(6, 0, { is_reprint: true }))
    for (const id of ['o1', 'o4', 'o5', 'o6']) expect(store.create(db, { payerId: 'k', title: null, managerName: '', orderIds: [id] }, at, '')).toMatchObject({ ok: false, status: 409 })
    expect(store.candidates(db, 'k')).toEqual([])
  })
  it('the invoice closes the composition, cancelling it opens again', () => {
    const { db, s } = setup()
    db.orders.push(order(4, 10))
    must(store.issueInvoice(db, s, invoice, at, ''))
    expect(store.addOrders(db, s, ['o4'], at, '')).toMatchObject({ ok: false, status: 409 })
    expect(store.removeOrder(db, s, 'o1', at, '')).toMatchObject({ ok: false, status: 409 })
    expect(store.disband(db, s)).toMatchObject({ ok: false, status: 409 })
    must(store.cancelInvoice(s, at, ''))
    expect(store.addOrders(db, s, ['o4'], at, '').ok).toBe(true)
  })
  it('without the last order the document disappears and its number is not used again', () => {
    const { db, s } = setup()
    for (const id of ['o1', 'o2']) must(store.removeOrder(db, s, id, at, ''))
    expect(must(store.removeOrder(db, s, 'o3', at, ''))).toBeNull()
    expect(db.superOrders).toEqual([])
    expect(must(store.create(db, { payerId: 'k', title: null, managerName: '', orderIds: ['o1'] }, at, '')).number).toBe('ЗВ-0002')
  })
})

describe('orders under a contract are collected by themselves', () => {
  it('the first creates a document with the condition of the contract, the next joins it', () => {
    const db = make([order(1, 100), order(2, 200)])
    const s = store.autoCollect(db, db.orders[0], at)!
    expect(s.rule).toEqual({ kind: 'sum', amount: 1000 })
    expect(store.autoCollect(db, db.orders[1], at)).toBe(s)
    must(store.issueInvoice(db, s, invoice, at, ''))
    db.orders.push(order(3, 300))
    expect(store.autoCollect(db, db.orders[2], at)).not.toBe(s)
  })
  it('not without a contract and not a quote', () => {
    const db = make([order(1, 100, { customer_id: 'x' }), order(2, 100, { status: 'calculation' })])
    expect(db.orders.map((o) => store.autoCollect(db, o, at))).toEqual([null, null])
  })
})

describe('money', () => {
  it('partial, then full payment; the state follows', () => {
    const { db, s } = setup()
    db.orders[0].status = 'pending'
    const state = () => store.rowOf(db, s, at).state
    expect(store.addPayment(db, s, { method: 'bank', amount: 1, at }, at, '')).toMatchObject({ ok: false, status: 409 })
    expect(state()).toBe('open')
    must(store.issueInvoice(db, s, invoice, at, ''))
    expect(state()).toBe('invoiced')
    must(store.addPayment(db, s, { method: 'bank', amount: 250, at }, at, ''))
    expect(state()).toBe('partial')
    expect(db.orders.map((o) => o.payment_status)).toEqual(['paid', 'pending', 'pending'])
    expect(db.orders.map((o) => o.status)).toEqual(['paid', 'execution', 'execution'])
    expect(store.viewOf(db, s, at).orders.map((o) => o.paidAmount)).toEqual([0, 150, 100])
    expect(store.cancelInvoice(s, at, '')).toMatchObject({ ok: false })
    expect(store.addPayment(db, s, { method: 'bank', amount: 351, at }, at, '')).toMatchObject({ ok: false, status: 422 })
    must(store.addPayment(db, s, { method: 'cash', amount: 350, at }, at, ''))
    expect(store.rowOf(db, s, at)).toMatchObject({ state: 'paid', due: 0, received: 600 })
  })
  it('an order paid before counts as received and is not billed', () => {
    const { db, s } = setup()
    db.orders[2].payment_status = 'paid'
    must(store.issueInvoice(db, s, invoice, at, ''))
    expect(store.rowOf(db, s, at)).toMatchObject({ total: 600, received: 300, due: 300 })
    expect(s.invoice!.amount).toBe(300)
  })
  it('a changed or canceled order asks to refresh the invoice', () => {
    const { db, s } = setup()
    must(store.issueInvoice(db, s, invoice, at, ''))
    expect(store.viewOf(db, s, at).changedTo).toBeNull()
    db.orders[2].status = 'canceled'
    expect(store.viewOf(db, s, at).changedTo).toBe(300)
    must(store.refreshInvoice(db, s, at, ''))
    expect(store.viewOf(db, s, at)).toMatchObject({ changedTo: null, due: 300 })
  })
  it('overdue by the date of the invoice', () => {
    const { db, s } = setup()
    must(store.issueInvoice(db, s, invoice, at, ''))
    expect(store.rowOf(db, s, new Date(2026, 11, 2, 18)).overdue).toBe(false)
    expect(store.rowOf(db, s, new Date(2026, 11, 3, 9)).overdue).toBe(true)
  })
})

describe('order states', () => {
  it('an order of a super-order is not marked paid by hand; under a contract it goes into production', () => {
    const base = { status: 'pending', payment_status: 'pending', in_merged: true, imposed: true } as const
    expect(stateOptions('manager', { ...base, on_contract: true }).forward[0]).toEqual({ status: 'execution', disabled: null })
    expect(stateOptions('manager', { ...base, on_contract: false }).forward[0]).toEqual({ status: 'paid', disabled: 'Оплата через зведене замовлення' })
  })
})

it('demo data shows every state', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
  const { db: mockDb } = await import('../db')
  const rows = mockDb.superOrders.map((s) => store.rowOf(mockDb, s, at))
  expect(new Set(rows.map((r) => r.state))).toEqual(new Set(['open', 'invoiced', 'partial', 'paid']))
  expect(rows.some((r) => r.overdue)).toBe(true)
})
