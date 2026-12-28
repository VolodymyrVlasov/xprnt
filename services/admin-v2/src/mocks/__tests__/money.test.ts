import { beforeEach, describe, expect, it, vi } from 'vitest'

import { feeIn, numbersIn, operationState } from '@/features/money/model'
import type { BankOperation } from '@/features/money/types'
import type { Order } from '@/types'

import type { Result } from '../mergedStore'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
const { db, resetDb } = await import('../db')
const merged = await import('../mergedStore')
const store = await import('../moneyStore')
const { generateItems } = await import('../data/orderDoc')

const at = new Date(2026, 10, 25, 14, 30)
const iryna = { name: 'Ірина Кардаш', manual: true }
const live = () => import('../db').then((m) => m.db)
let d: typeof db
const order = (n: string) => d.orders.find((o) => o.number === n)!
const must = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(r.detail)
  return r.value
}
const refused = (r: Result<unknown>) => (r.ok ? 'ok' : r.detail)
/** three items: 400 + 480 + 600 */
const items = (o: Order) => {
  const [i] = generateItems(o)
  return [400, 480, 600].map((price, n) => ({ ...i, id: `i${n}`, name: `Виріб ${n}`, qty: 100, price, discount: 0 }))
}
const back = (o: Order, picked: Record<string, number>, key?: string) => store.returnOrder(d, o, items(o), { key, items: Object.entries(picked).map(([id, quantity]) => ({ id, quantity })), reason: 'Брак' }, at, iryna)
const sales = (o: Order) => store.receiptsOf(d, o.id).filter((r) => r.kind === 'sale')
const transfer = (o: Order, p: Partial<BankOperation> = {}): BankOperation => ({ id: 't1', externalId: 'REF1', companyId: o.company_id, bank: 'privat', account: '7031', documentNo: '55', at: at.toISOString(), party: o.customer_name, partyCode: null, purpose: `Оплата за ${o.number}`, amount: Number(o.total_price), kind: 'income', allocations: [], refunds: [], ...p })

beforeEach(async () => {
  resetDb()
  d = await live()
})

describe('seed', () => {
  it('every paid order has its money and, unless it was a transfer, its receipt', () => {
    for (const o of d.orders.filter((x) => x.payment_status === 'paid' && Number(x.total_price) > 0)) {
      const m = store.moneyOf(d, o)
      expect([o.number, m.due]).toEqual([o.number, 0])
      expect([o.number, m.missing > 0]).toEqual([o.number, m.receipts.some((r) => r.state === 'error')])
    }
  })
  it('numbers of payments and receipts are unique', () => {
    const payments = [...d.money.payments.map((p) => p.number), ...d.superOrders.flatMap((s) => s.payments.map((p) => p.number))]
    expect(new Set(payments).size).toBe(payments.length)
    const receipts = d.money.receipts.flatMap((r) => r.number ?? [])
    expect(new Set(receipts).size).toBe(receipts.length)
  })
  it('W-2481 as on the board Order-Related', () => {
    const m = store.moneyOf(d, order('W-2481'))
    expect([m.received, m.refunded, m.fiscalized, m.missing]).toEqual([4860, 1150, 3710, 0])
  })
})

describe('payments by hand', () => {
  it('cash: the order is paid, the receipt is issued, the author is kept', () => {
    const o = order('W-2494')
    const p = must(store.addPayment(d, o, { method: 'cash', amount: 1480 }, at, iryna))
    const r = must(store.issueSale(d, o, { method: 'cash', amount: 1480 }, at, iryna))
    expect([o.status, o.payment_status, o.payment_method]).toEqual(['paid', 'paid', 'cash'])
    expect([p.posting.author, p.posting.manual, r.posting.author, r.state]).toEqual(['Ірина Кардаш', true, 'Ірина Кардаш', 'done'])
    expect(d.history.some((e) => e.order_id === o.id && e.author === 'Ірина Кардаш' && e.text.includes(p.number))).toBe(true)
  })
  it('without a contract only the whole sum, under a contract also a part', () => {
    const o = order('W-2494')
    expect(refused(store.addPayment(d, o, { method: 'cash', amount: 1000 }, at, iryna))).toContain('Без договору лише повна оплата')
    const c = d.clientCompanies.find((x) => x.contract && x.contract.type !== 'offer')!
    o.customer_id = c.id
    must(store.addPayment(d, o, { method: 'cash', amount: 1000 }, at, iryna))
    expect([o.status, o.payment_status]).toEqual(['pending', 'pending'])
    expect(refused(store.addPayment(d, o, { method: 'cash', amount: 500 }, at, iryna))).toContain('До сплати лишилось')
    must(store.addPayment(d, o, { method: 'cash', amount: 480 }, at, iryna))
    expect(refused(store.addPayment(d, o, { method: 'cash', amount: 1 }, at, iryna))).toBe('Замовлення вже оплачено')
  })
  it('the ТОВ takes only transfers', () => {
    const o = order('W-2494')
    o.company_id = d.ownCompanies.find((c) => !c.retail)!.id
    expect(store.moneyOf(d, o).ways).toEqual(['bank'])
    expect(refused(store.addPayment(d, o, { method: 'card', amount: 1480 }, at, iryna))).toContain('лише оплату на рахунок')
    expect(d.money.receipts.some((r) => r.companyId === o.company_id)).toBe(false)
  })
  it('the income of the year: received without what was returned', () => {
    const o = order('W-2494')
    const c = d.ownCompanies.find((x) => x.id === o.company_id)!
    const income = () => store.incomeOf(d, c, at.getFullYear())
    const before = income()
    must(store.addPayment(d, o, { method: 'cash', amount: 1480 }, at, iryna))
    must(store.issueSale(d, o, { method: 'cash', amount: 1480 }, at, iryna))
    must(back(o, { i1: 100 }))
    c.otherIncome = { year: at.getFullYear(), amount: 5000 }
    expect(Math.round(income() - before)).toBe(6000)
    expect(store.incomeOf(d, c, at.getFullYear() + 1)).toBe(0)
  })
  it('the same form sent twice makes one payment and one receipt', () => {
    const o = order('W-2494')
    const twice = () => [store.addPayment(d, o, { key: 'k', method: 'cash', amount: 1480 }, at, iryna), store.issueSale(d, o, { key: 'k', method: 'cash', amount: 1480 }, at, iryna)].map((r) => must<{ id: string }>(r).id)
    expect(twice()).toEqual(twice())
    expect([store.paymentsOf(d, o.id).length, sales(o).length]).toEqual([1, 1])
  })
  it('a transaction is posted once; a service needs its number', () => {
    must(store.addPayment(d, order('W-2494'), { method: 'liqpay', amount: 1480, externalId: '77' }, at, iryna))
    expect(refused(store.addPayment(d, order('W-2493'), { method: 'liqpay', amount: 620, externalId: '77' }, at, iryna))).toContain('вже проведено')
    expect(refused(store.addPayment(d, order('W-2493'), { method: 'liqpay', amount: 620 }, at, iryna))).toBe('Вкажіть номер транзакції')
  })
  it('the late notification confirms the manual payment instead of paying again', () => {
    const o = order('W-2494')
    const p = must(store.addPayment(d, o, { method: 'liqpay', amount: 1480, externalId: '7' }, at, iryna))
    must(store.issueSale(d, o, { method: 'liqpay', amount: 1480 }, at, iryna))
    for (let i = 0; i < 2; i++) expect(must(store.gatewayPaid(d, { orderId: o.id, method: 'liqpay', externalId: '777', amount: 1480, at: at.toISOString() }, at)).repeated).toBe(true)
    expect([store.paymentsOf(d, o.id).length, sales(o).length, p.externalId, p.posting.author]).toEqual([1, 1, '777', 'Ірина Кардаш'])
  })
  it('a mistaken payment is canceled with a reason, but not when a receipt stands on it', () => {
    const o = order('W-2494')
    const p = must(store.addPayment(d, o, { method: 'cash', amount: 1480 }, at, iryna))
    expect(refused(store.cancelPayment(d, p, '', at, iryna))).toBe('Вкажіть причину')
    must(store.cancelPayment(d, p, 'Не те замовлення', at, iryna))
    expect([o.status, o.payment_status, store.moneyOf(d, o).due]).toEqual(['pending', 'pending', 1480])
    const q = must(store.addPayment(d, o, { method: 'cash', amount: 1480 }, at, iryna))
    must(store.issueSale(d, o, { method: 'cash', amount: 1480 }, at, iryna))
    expect(refused(store.cancelPayment(d, q, 'x', at, iryna))).toContain('чек повернення')
  })
  it('the stage «Оплачено» set by hand leaves a payment, and the missing receipt is visible', () => {
    const o = order('W-2494')
    o.status = 'paid'
    store.payByStatus(d, o, at, iryna)
    const m = store.moneyOf(d, o)
    expect([m.received, m.missing, o.payment_status]).toEqual([1480, 1480, 'paid'])
  })
})

describe('receipts', () => {
  it('online payment: the system issues the receipt', () => {
    const p = must(store.checkGateway(d, order('W-2479'), at))!
    expect([p.posting.manual, order('W-2479').status, sales(order('W-2479'))[0].state]).toEqual([false, 'paid', 'done'])
    expect(must(store.checkGateway(d, order('W-2479'), at))).toBe(null)
  })
  it('no second receipt for the same money', () => {
    const o = d.orders.find((x) => x.payment_status === 'paid' && sales(x)[0]?.state === 'done')!
    const before = d.money.receipts.length
    expect(refused(store.issueSale(d, o, { method: 'cash', amount: 1 }, at, iryna))).toContain('Чек уже є')
    expect(refused(store.recordOutside(d, o, { number: '4009999999', at, reason: 'x' }, at, iryna))).toContain('Чек уже є')
    expect(d.money.receipts.length).toBe(before)
  })
  it('a failed receipt is finished as the same document: repeated, by hand, or entered from the cabinet', () => {
    const failed = () => d.money.receipts.find((r) => r.state === 'error')!
    const r = failed()
    const tag = r.tag
    expect(must(store.retryReceipt(d, r, at, iryna)).state).toBe('error')
    const o = d.orders.find((x) => x.id === r.orderId)!
    must(store.recordOutside(d, o, { number: '4009999999', at, reason: 'Фіскалізовано в кабінеті' }, at, iryna))
    expect([sales(o).length, r.state, r.number, r.outside, r.posting.author]).toEqual([1, 'done', '4009999999', true, 'Ірина Кардаш'])
    expect(refused(store.retryReceipt(d, r, at, iryna))).toContain('Чек уже фіскалізовано')
    resetDb()
    return live().then((fresh) => {
      d = fresh
      const again = failed()
      const o2 = d.orders.find((x) => x.id === again.orderId)!
      store.register(d, again).state = 'on'
      must(store.issueSale(d, o2, { method: again.method, amount: again.amount }, at, iryna))
      expect([sales(o2).length, again.state, again.tag]).toEqual([1, 'done', tag])
    })
  })
  it('a transfer needs no receipt', () => {
    const o = order('W-2492')
    must(store.addPayment(d, o, { method: 'bank', amount: 9350, externalId: '9' }, at, iryna))
    expect(refused(store.issueSale(d, o, { method: 'cash', amount: 9350 }, at, iryna))).toBe('Переказ на рахунок чека не потребує')
  })
  it('return: chosen items of the order, none of them twice, the whole order in the end', () => {
    const o = order('W-2494')
    must(store.addPayment(d, o, { method: 'cash', amount: 1480 }, at, iryna))
    const r = must(store.issueSale(d, o, { method: 'cash', amount: 1480 }, at, iryna))
    expect([refused(back(o, {})), refused(back(o, { i1: 101 })), refused(back(o, { x: 1 }))]).toEqual(['Виберіть вироби', 'Виріб 1: повернути можна до 100 шт', 'Виробу немає в замовленні'])
    const [first] = must(back(o, { i1: 100 }, 'k'))
    expect(must(back(o, { i1: 100 }, 'k'))).toEqual([first])
    expect([first.amount, first.state, first.sourceId, first.returned]).toEqual([480, 'done', r.id, [{ itemId: 'i1', name: 'Виріб 1', quantity: 100, sum: 480 }]])
    expect([store.returnable(d, r), store.moneyOf(d, o).fiscalized, store.moneyOf(d, o).missing, o.payment_status]).toEqual([1000, 1000, 0, 'paid'])
    expect(refused(back(o, { i1: 1 }))).toBe('Виріб 1: уже повернено')
    expect(must(back(o, { i0: 25 }))[0].amount).toBe(100)
    expect(must(back(o, { i0: 75, i2: 100 }))[0].amount).toBe(900)
    expect([o.payment_status, refused(back(o, { i0: 1 }))]).toEqual(['refunded', 'Чек уже повернено'])
  })
  it('return: once the making has started, the materials not used on a started item', () => {
    const o = order('W-2494')
    must(store.addPayment(d, o, { method: 'card', amount: 1480 }, at, iryna))
    must(store.issueSale(d, o, { method: 'card', amount: 1480 }, at, iryna))
    const give = (id: string, quantity: number, materials: number) => store.returnOrder(d, o, list, { items: [{ id, quantity, materials }], reason: 'Клієнт відмовився' }, at, iryna)
    const list = items(o).map((i, n) => ({ ...i, ready: n === 0 }))
    o.status = 'paid'
    expect(store.orderReturn(d, o, list).lines.map((l) => l.made)).toEqual(['new', 'new', 'new'])
    expect(refused(give('i1', 0, 50))).toContain('лише за розпочатий виріб')
    Object.assign(o, { status: 'canceled', canceled_from: 'printing' })
    expect(store.orderReturn(d, o, list).lines.map((l) => l.made)).toEqual(['made', 'started', 'started'])
    expect(refused(give('i1', 50, 240.01))).toContain('до 240,00')
    expect(refused(give('i1', 0, 0))).toContain('вкажіть кількість')
    const [r] = must(give('i1', 50, 100))
    expect([r.amount, r.returned!.map((l) => [l.quantity, l.sum, l.materials])]).toEqual([340, [[50, 240, undefined], [0, 100, true]]])
    // the pieces that are left cost less by the materials already returned
    expect(store.orderReturn(d, o, list).lines[1]).toMatchObject({ left: 50, rest: 140 })
    expect(refused(give('i1', 0, 141))).toContain('до 140,00')
    expect(must(back(o, { i1: 50 }))[0].amount).toBe(140)
    expect(must(back(o, { i0: 100, i2: 100 }))[0].amount).toBe(1000)
  })
  it('return: a discount of the order falls on every item, the kopecks meet', () => {
    const o = order('W-2494')
    o.total_price = '1000'
    must(store.addPayment(d, o, { method: 'card', amount: 1000 }, at, iryna))
    must(store.issueSale(d, o, { method: 'card', amount: 1000 }, at, iryna))
    expect(must(back(o, { i0: 100 }))[0].amount).toBe(270.27)
    expect(must(back(o, { i1: 100, i2: 100 }))[0].amount).toBe(729.73)
  })
  it('return: an order paid in two ways gets a receipt for each of them', () => {
    const o = order('W-2494')
    o.customer_id = d.clientCompanies.find((x) => x.contract && x.contract.type !== 'offer')!.id
    for (const [method, amount] of [['card', 500], ['cash', 980]] as const) {
      must(store.addPayment(d, o, { method, amount }, at, iryna))
      must(store.issueSale(d, o, { method, amount }, at, iryna))
    }
    const rs = must(back(o, { i1: 100, i2: 100 }))
    expect(rs.map((r) => [r.method, r.amount])).toEqual([['card', 500], ['cash', 580]])
    for (const r of rs) expect(r.returned!.reduce((n, l) => n + l.sum, 0)).toBe(r.amount)
    expect(store.orderReturn(d, o, items(o)).lines.map((l) => l.left)).toEqual([100, 0, 0])
  })
  it('return: no more cash than the drawer has', () => {
    const o = order('W-2494')
    must(store.addPayment(d, o, { method: 'cash', amount: 1480 }, at, iryna))
    must(store.issueSale(d, o, { method: 'cash', amount: 1480 }, at, iryna))
    must(store.moveCash(d, store.tillOf(o), { kind: 'cashOut', amount: store.drawerOf(d, store.tillOf(o)) - 100, comment: '' }, at, iryna))
    expect(refused(back(o, { i1: 100 }))).toContain('У касі лише')
  })
  it('shift: opens with the first receipt, closes once, the money stays in the drawer', () => {
    const o = order('W-2494')
    must(store.addPayment(d, o, { method: 'cash', amount: 1480 }, at, iryna))
    must(store.issueSale(d, o, { method: 'cash', amount: 1480 }, at, iryna))
    const s = store.openShift(d, store.tillOf(o))!
    const { drawer } = store.shiftTotals(d, s)
    expect(drawer).toBeGreaterThanOrEqual(1480)
    expect(refused(store.moveCash(d, store.tillOf(o), { kind: 'cashOut', amount: drawer + 1, comment: '' }, at, iryna))).toContain('У касі лише')
    must(store.closeShift(d, store.tillOf(o), at, iryna))
    expect(refused(store.closeShift(d, store.tillOf(o), at, iryna))).toBe('Зміну вже закрито')
    expect(store.shiftTotals(d, s).drawer).toBe(drawer)
  })
})

describe('acquiring', () => {
  const payouts = () => d.money.operations.filter((o) => o.kind === 'payout')
  it('seed: every payout is on the account of its service and meets its payments', () => {
    expect(payouts().length).toBeGreaterThan(0)
    for (const op of payouts()) {
      const p = store.payoutOf(d, op)!
      expect([op.id, p.gap, p.fee > 0, d.money.settings.connections[op.companyId][p.service]!.account]).toEqual([op.id, 0, true, op.bank])
      expect(Math.round(p.payments.reduce((n, x) => n + x.fee, 0) * 100)).toBe(Math.round(p.fee * 100))
    }
  })
  it('the fee is read from the statement; without it — what is missing in the payout', () => {
    expect([feeIn('оплат: 3, сума 4860,00, комісія 1 072,90'), feeIn('Комісія банку: 12.5 грн'), feeIn('за друк')]).toEqual([1072.9, 12.5, null])
    const op = payouts()[0]
    const { fee } = store.payoutOf(d, op)!
    op.purpose = op.purpose.replace(/, комісія.*/, '')
    expect(store.payoutOf(d, op)).toMatchObject({ fee, gap: 0 })
    op.purpose += ', комісія 1,00'
    expect(store.payoutOf(d, op)!.gap).not.toBe(0)
  })
  it('a loaded payout is recognised only on the account of the service', () => {
    const o = order('W-2494')
    const own = d.money.settings.connections[o.company_id].liqpay!.account!
    const income = (id: string, bank: 'privat' | 'mono') => transfer(o, { id, externalId: id, documentNo: id, bank, party: 'LiqPay', purpose: 'Відшкодування за 24.11.2026', amount: 100 })
    store.loadOperations(d, [income('a', own), income('b', own === 'mono' ? 'privat' : 'mono')], at)
    expect(['a', 'b'].map((id) => d.money.operations.find((x) => x.id === id)!.kind)).toEqual(['payout', 'income'])
  })
})

describe('bank', () => {
  it('finds our numbers in a purpose', () => {
    expect(numbersIn('Оплата за W 2481, О-0941 та рах. РФ-00231')).toEqual(['W-2481', 'O-0941', 'РФ-00231'])
    expect(numbersIn('ПДВ 20% 2481 грн, договір 1234, тел 0441234567')).toEqual([])
  })
  it('a number of the order: posted by the system, loaded once', () => {
    const o = order('W-2492')
    expect(store.loadOperations(d, [transfer(o), transfer(o)], at)).toEqual({ added: 1, allocated: 1, confirmed: 0 })
    expect([o.status, store.paymentsOf(d, o.id).length, store.paymentsOf(d, o.id)[0].posting.author]).toEqual(['paid', 1, 'Система'])
  })
  it('another company or no number: waits for a person', () => {
    const o = order('W-2492')
    const other = d.ownCompanies.find((c) => c.id !== o.company_id)!.id
    store.loadOperations(d, [transfer(o, { companyId: other }), transfer(o, { externalId: 'REF2', id: 't2', purpose: 'за друк' })], at)
    const [a, b] = ['t1', 't2'].map((id) => d.money.operations.find((x) => x.id === id)!)
    expect([operationState(a), store.hintOf(d, a, at)?.why, store.hintOf(d, b, at)?.number]).toEqual(['new', 'інша компанія', 'W-2492'])
    expect(o.payment_status).toBe('pending')
  })
  it('a short transfer waits for a person, then the rest is paid', () => {
    const o = order('W-2492')
    const op = transfer(o, { amount: 9000 })
    expect(store.loadOperations(d, [op], at)).toEqual({ added: 1, allocated: 0, confirmed: 0 })
    expect(store.hintOf(d, op, at)?.why).toContain('менше за борг на 350')
    must(store.allocate(d, op, [{ id: o.id, amount: 9000 }], at, iryna))
    expect([o.payment_status, store.moneyOf(d, o).due]).toEqual(['pending', 350])
  })
  it('income entered by hand is confirmed by the statement, not doubled', () => {
    const o = order('W-2492')
    must(store.addIncome(d, { key: 'k', companyId: o.company_id, service: 'privat', targetId: o.id, amount: 9350, at, documentNo: '55', party: '' }, at, iryna))
    const n = d.money.operations.length
    expect(store.loadOperations(d, [transfer(o)], at)).toEqual({ added: 0, allocated: 0, confirmed: 1 })
    expect([d.money.operations.length, store.paymentsOf(d, o.id).length]).toEqual([n, 1])
    expect(refused(store.addIncome(d, { companyId: o.company_id, service: 'privat', targetId: o.id, amount: 9350, at, documentNo: '55', party: '' }, at, iryna))).toContain('уже є')
  })
  it('a transfer posted in the order is attached to the operation when it comes', () => {
    const o = order('W-2492')
    const p = must(store.addPayment(d, o, { method: 'bank', amount: 9350, externalId: '1' }, at, iryna))
    expect(store.loadOperations(d, [transfer(o)], at).allocated).toBe(1)
    expect([store.paymentsOf(d, o.id).length, p.operationId, p.posting.author]).toEqual([1, 't1', 'Ірина Кардаш'])
  })
  it('without a number: the hint leads to the payment entered by hand', () => {
    const o = order('W-2492')
    must(store.addPayment(d, o, { method: 'bank', amount: 9350, externalId: '1' }, at, iryna))
    const op = transfer(o, { purpose: 'за друк' })
    store.loadOperations(d, [op], at)
    expect(store.hintOf(d, op, at)).toMatchObject({ number: 'W-2492', why: 'внесено вручну' })
    must(store.allocate(d, op, [{ id: o.id, amount: 9350 }], at, iryna))
    expect(store.paymentsOf(d, o.id).length).toBe(1)
  })
  it('one transfer for several orders, the rest is an overpayment, then a refund', () => {
    const [a, b] = [order('W-2492'), order('W-2494')]
    const op = transfer(a, { purpose: 'за друк', amount: 9350 + 1480 + 70 })
    store.loadOperations(d, [op], at)
    expect(refused(store.allocate(d, op, [{ id: a.id, amount: 9999 }], at, iryna))).toContain('до сплати')
    expect(store.paymentsOf(d, a.id).length).toBe(0)
    must(store.allocate(d, op, [{ id: a.id, amount: 9350 }, { id: b.id, amount: 1480 }], at, iryna))
    expect([a.status, b.status, operationState(op)]).toEqual(['paid', 'paid', 'over'])
    must(store.refundOperation(op, { amount: 70, iban: '', purpose: 'Переплата', reason: 'Переплата' }, at, iryna))
    expect(operationState(op)).toBe('done')
  })
  it('a canceled allocation returns the orders to waiting', () => {
    const o = order('W-2492')
    const op = transfer(o)
    store.loadOperations(d, [op], at)
    const p = store.paymentsOf(d, o.id)[0]
    expect(refused(store.cancelPayment(d, p, 'x', at, iryna))).toContain('Банку')
    must(store.unallocate(d, op, 'Не той клієнт', at, iryna))
    expect([o.status, operationState(op), p.canceled?.reason]).toEqual(['pending', 'new', 'Не той клієнт'])
  })
  it('an invoice of a super-order is paid by its number', () => {
    const s = d.superOrders.find((x) => x.invoice && merged.rowOf(d, x, at).state === 'invoiced')!
    const { due } = merged.rowOf(d, s, at)
    const op = transfer(d.orders[0], { companyId: s.invoice!.companyId, purpose: `рах. ${s.invoice!.number}`, amount: due })
    expect(store.loadOperations(d, [op], at).allocated).toBe(1)
    expect(merged.rowOf(d, s, at).state).toBe('paid')
  })
})
