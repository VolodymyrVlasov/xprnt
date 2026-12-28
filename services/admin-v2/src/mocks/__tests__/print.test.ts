import { beforeEach, describe, expect, it, vi } from 'vitest'

import { basisOf, goodsName, labelName, labelPages, numberWords, priceText, purposeText, sumWords, tonnes } from '@/features/print-forms/model'
import { cents } from '@/features/merged/model'
import type { Order } from '@/types'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
const { db, resetDb } = await import('../db')
const store = await import('../printStore')
const { generateItems } = await import('../data/orderDoc')
const { clientOf } = await import('../handlers/orderDoc')
const live = () => import('../db').then((m) => m.db)
let d: typeof db
const order = (n: string) => d.orders.find((o) => o.number === n)!
const docOf = (o: Order) => ({ ...store.orderDoc(d, o, clientOf(o), generateItems(o)), receipts: [] })
/** Intl puts a no-break space between the thousands */
const plain = (s: string) => s.replace(/\s/g, ' ')

beforeEach(async () => {
  resetDb()
  d = await live()
})

describe('sum in words', () => {
  it.each([
    [0, 'Нуль гривень 00 копійок'],
    [1, 'Одна гривня 00 копійок'],
    [4860, 'Чотири тисячі вісімсот шістдесят гривень 00 копійок'],
    [21_002.01, 'Двадцять одна тисяча дві гривні 01 копійка'],
    [1_112_013.55, 'Один мільйон сто дванадцять тисяч тринадцять гривень 55 копійок'],
    [19.99, 'Девʼятнадцять гривень 99 копійок'],
  ])('%s', (n, text) => expect(sumWords(n)).toBe(text))
  it('gender of the counted thing', () => expect([numberWords(1, 'n'), numberWords(22, 'm'), numberWords(2000, 'n')]).toEqual(['одне', 'двадцять два', 'дві тисячі']))
})

describe('price of one piece', () => {
  it('has as many digits as price × quantity needs to be the sum', () => {
    expect([priceText(2140, 1000), priceText(1570, 300), priceText(500, 100), priceText(1150, 400)].map(plain)).toEqual(['2,14', '5,23333', '5,00', '2,875'])
    for (const [sum, n] of [[1570, 300], [999.99, 700], [380, 3], [12340, 7]]) expect(cents(Number(plain(priceText(sum, n)).replace(' ', '').replace(',', '.')) * n)).toBe(sum)
  })
})

describe('names of goods', () => {
  it('have no operations', () => {
    expect(goodsName('Наліпка кругла, плівка біла глянцева', 'Ø 50 мм · 4+0 · ламінація матова · плотерна порізка')).toBe('Наліпка кругла, плівка біла глянцева, Ø 50 мм, 4+0, ламінація матова')
    expect(goodsName('Листівки А6', '4+0 · цифровий друк · гільйотина')).toBe('Листівки А6, 4+0')
  })
  it('no document of the demo orders speaks of services', () => {
    for (const o of d.orders) for (const l of docOf(o).lines) expect(l.name).not.toMatch(/послуг|робот|друк|порізк|гільйотин|виготовл/i)
  })
  it('on a label are short, with the size', () => {
    expect([labelName('Наліпка кругла, плівка біла', 'Ø 50 мм · 4+0'), labelName('Візитки 90 × 50 мм', '4+4'), labelName('Банер', '4+0')]).toEqual(['Наліпка кругла Ø 50 мм', 'Візитки 90 × 50 мм', 'Банер'])
  })
})

describe('label', () => {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `${i}`, label: `${i}`, quantity: 1, unit: 'шт', sum: null }))
  it('the rest goes to the next one', () => {
    expect(labelPages(lines(4), 's', true).map((p) => p.length)).toEqual([3, 1])
    expect(labelPages(lines(9), 'q', false)).toHaveLength(1)
    expect(labelPages(lines(0), 's', false)).toHaveLength(1)
  })
})

describe('documents', () => {
  it('lines add up to the total of the order, discounts included', () => {
    for (const o of d.orders) {
      const doc = docOf(o)
      expect([o.number, cents(doc.lines.reduce((n, l) => n + l.sum!, 0))]).toEqual([o.number, Number(o.total_price)])
    }
  })
  it('a company of the client is the buyer, its contract is the basis', () => {
    const doc = docOf(order('W-2481'))
    expect(doc.buyer.name).toContain('Кавова гільдія')
    expect(basisOf({ ...doc, buyer: { ...doc.buyer, contract: '08/2025', contractSeller: 'x' }, issued: [{ kind: 'invoice', ref: 'W-2481', number: 'W-2481', date: '2026-11-25', companyId: 'x', at: '', author: '' }] }, 'waybill', { id: 'x', offer: false })).toBe('Договір № 08/2025, рахунок-фактура № W-2481 від 25.11.2026')
    const free = { ...doc, buyer: { ...doc.buyer, contract: null } }
    expect(basisOf(free, 'invoice', { id: 'x', offer: false })).toBe('Замовлення W-2481')
    expect(basisOf(free, 'invoice', { id: 'x', offer: true })).toBe('Публічна оферта, замовлення W-2481')
    // another company of ours is not a side of the contract
    expect(basisOf({ ...doc, buyer: { ...doc.buyer, contract: '08/2025', contractSeller: 'x' } }, 'invoice', { id: 'y', offer: false })).toBe('Замовлення W-2481')
  })
  it('the invoice of a super-order holds the goods it is issued for', () => {
    for (const s of d.superOrders) {
      const doc = store.mergedDoc(d, s, generateItems)
      if (s.invoice) expect([s.number, doc.total]).toEqual([s.number, s.invoice.amount])
      expect(cents(doc.lines.reduce((n, l) => n + l.sum!, 0))).toBe(doc.total)
    }
  })
  it('the orders of a super-order are printed apart, but without invoices of their own', async () => {
    const { rowOf } = await import('../mergedStore')
    for (const s of d.superOrders) {
      const { orderNumbers } = rowOf(d, s, new Date())
      const docs = orderNumbers.map((n) => docOf(order(n)))
      expect(docs.every((x) => x.superOrder === s.number)).toBe(true)
      expect(orderNumbers.some((n) => ['canceled', 'returned'].includes(order(n).status))).toBe(false)
    }
  })
  it('workers see neither sums nor the client', () => {
    const text = JSON.stringify(store.withoutPrices(docOf(order('W-2481'))))
    expect(text).not.toContain('Кавова')
    expect(text).not.toContain('2140')
  })
  it('the purpose of the payment is for goods', () => {
    expect(purposeText('W-1', '2026-11-25', false, 100)).toBe('Оплата за товар згідно з рахунком № W-1 від 25.11.2026, без ПДВ')
    expect(purposeText('W-1', '2026-11-25', true, 120)).toContain('ПДВ 20 % 20,00 грн')
  })
  it('kilograms go to the ТТН in tonnes', () => expect([tonnes(14), tonnes(0.35)]).toEqual(['0,014', '0,00035']))
})

describe('journal of the forms', () => {
  const form = { kind: 'waybill' as const, ref: 'W-2481', number: 'W-2481', date: '2026-11-27', companyId: 'c1', at: '1', author: 'a' }
  it('printing again keeps one document, another number is a second one', () => {
    expect(store.issue(d, form)).toBe(true)
    expect(store.issue(d, { ...form, at: '2' })).toBe(false)
    expect(store.issue(d, { ...form, number: 'W-2481/2' })).toBe(true)
    expect(d.printForms.map((f) => [f.number, f.at])).toEqual([['W-2481', '1'], ['W-2481/2', '1']])
  })
})

describe('act of reconciliation', () => {
  const entry = (date: string, debit: number, credit: number, companyId = 'a') => ({ date, text: '', debit, credit, companyId })
  it('what was before the period is the opening balance; every company has its own act', () => {
    const all = [entry('2026-09-30', 500, 0), entry('2026-10-01', 0, 200), entry('2026-10-05', 700, 0), entry('2026-10-05', 90, 0, 'b'), entry('2026-12-01', 1, 0)]
    expect(store.reconcile(all, 'a', '2026-10-01', '2026-11-30')).toMatchObject({ opening: 500, rows: [{ credit: 200 }, { debit: 700 }] })
  })
  it('goods count when they are handed over, a printed waybill gives its number, date and seller', () => {
    const o = d.orders.find((x) => x.status === 'successful' && x.payment_status === 'paid' && !x.super_order_id && Number(x.total_price) > 0)!
    const id = clientOf(o).payer_company_id ?? clientOf(o).contact_id!
    const mine = () => store.entriesOf(d, id, clientOf).filter((e) => e.text.includes(o.number))
    expect(mine()).toMatchObject([{ debit: Number(o.total_price), companyId: o.company_id }])
    store.issue(d, { kind: 'waybill', ref: o.number, number: `${o.number}/2`, date: '2026-11-20', companyId: 'z', at: '', author: '' })
    expect(mine()).toMatchObject([{ date: '2026-11-20', companyId: 'z', text: `Видаткова накладна № ${o.number}/2` }])
    o.status = 'printing'
    expect(mine()).toEqual([])
  })
  it('goods of a super-order belong to the company of its invoice, as its payments do', () => {
    const o = d.orders.find((x) => x.status === 'successful' && Number(x.total_price) > 0 && d.superOrders.some((s) => s.number === x.super_order_id && s.invoice && s.invoice.companyId !== x.company_id))!
    const s = d.superOrders.find((x) => x.number === o.super_order_id)!
    expect(store.entriesOf(d, s.payerId, clientOf).find((e) => e.text.includes(o.number))).toMatchObject({ companyId: s.invoice!.companyId })
  })
  it('a refund is money back: a negative credit', () => {
    const p = d.money.payments.find((x) => !x.canceled && x.amount > 10)!
    const o = d.orders.find((x) => x.id === p.orderId)!
    const id = clientOf(o).payer_company_id ?? clientOf(o).contact_id!
    const sum = () => store.entriesOf(d, id, clientOf).reduce((n, e) => n + e.credit, 0)
    const before = sum()
    p.refunds.push({ id: 'r', number: 'ПП-1', amount: 10, posting: { author: '', manual: true, at: '2026-11-25T10:00:00.000Z' } })
    expect(cents(sum())).toBe(cents(before - 10))
  })
})
