import { beforeEach, describe, expect, it, vi } from 'vitest'

import { changeOf, failedSale, stepOf } from '@/features/pos/model'
import type { Order } from '@/types'

import type { Result } from '../mergedStore'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
const { db, resetDb } = await import('../db')
const store = await import('../moneyStore')
const { phoneOf, posOrders } = await import('../posStore')

const at = new Date(2026, 10, 25, 14, 30)
const iryna = { name: 'Ірина Кардаш', manual: true }
let d: typeof db
const must = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(r.detail)
  return r.value
}
const list = (tab: 'pay' | 'receipts', q = '') => posOrders(d, { tab, q }, at)
const step = (o: Order) => stepOf({ money: store.moneyOf(d, o), status: o.status, mergedNumber: null })
/** an order that waits for money and may be paid at the counter */
const waiting = () => {
  const id = list('pay').find((r) => step(d.orders.find((o) => o.id === r.id)!) === 'pay')!.id
  return d.orders.find((o) => o.id === id)!
}

beforeEach(async () => {
  resetDb()
  d = await import('../db').then((m) => m.db)
})

describe('list of the cashier', () => {
  it('«До оплати»: every order has something to do at the counter, money without a receipt first', () => {
    const steps = list('pay').map((r) => step(d.orders.find((o) => o.id === r.id)!))
    expect(steps.length).toBeGreaterThan(0)
    expect(steps.every((s) => s === 'pay' || s === 'receipt')).toBe(true)
    expect(steps.lastIndexOf('receipt')).toBe(steps.filter((s) => s === 'receipt').length - 1)
  })
  it('a paid order goes from «До оплати» to the top of «Чеки»', () => {
    const o = waiting()
    const amount = store.moneyOf(d, o).due
    must(store.addPayment(d, o, { method: 'cash', amount }, at, iryna))
    expect(step(o)).toBe('receipt')
    must(store.issueSale(d, o, { method: 'cash', amount }, at, iryna))
    expect(step(o)).toBe('done')
    expect(list('pay').some((r) => r.id === o.id)).toBe(false)
    expect(list('receipts')[0].id).toBe(o.id)
  })
  it('the register is down: the order stays in the list, a repeat finishes the same receipt', () => {
    const o = waiting()
    const amount = store.moneyOf(d, o).due
    const prro = d.money.settings.connections[o.company_id].prro!
    must(store.addPayment(d, o, { method: 'cash', amount }, at, iryna))
    prro.state = 'error'
    must(store.issueSale(d, o, { method: 'cash', amount }, at, iryna))
    expect([step(o), list('pay').some((r) => r.id === o.id)]).toEqual(['receipt', true])
    prro.state = 'on'
    must(store.retryReceipt(d, failedSale(store.moneyOf(d, o))!, at, iryna))
    expect([step(o), store.receiptsOf(d, o.id).length]).toEqual(['done', 1])
  })
  it('search goes over all orders: number, client, phone in any form', () => {
    const o = d.orders.find((x) => phoneOf(d, x)?.startsWith('+380'))!
    const local = phoneOf(d, o)!.slice(3)
    for (const q of [o.number.toLowerCase(), o.customer_name, local, `${local.slice(0, 3)} ${local.slice(3)}`, phoneOf(d, o)!]) expect(list('pay', q).map((r) => r.number)).toContain(o.number)
  })
})

describe('what may be done', () => {
  it('a company without a register, a super-order and a canceled order take no money here', () => {
    const o = waiting()
    const money = store.moneyOf(d, o)
    expect(stepOf({ money: { ...money, ways: ['bank'] }, status: o.status, mergedNumber: null })).toBe('account')
    expect(stepOf({ money, status: o.status, mergedNumber: 'ЗВ-0014' })).toBe('merged')
    expect(stepOf({ money, status: 'canceled', mergedNumber: null })).toBe('closed')
  })
  it('change: an empty field is exactly the sum, less than the sum is refused', () => {
    expect([changeOf(4860, null), changeOf(4860, 5000), changeOf(4860, 4860), changeOf(4860, 4859.99)]).toEqual([0, 140, 0, null])
    expect(changeOf(0.1, 0.3)).toBe(0.2)
  })
})
