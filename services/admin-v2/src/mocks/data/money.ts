/**
 * Seed of «Каса і Банк»: a payment for every paid order, a receipt where the law wants one, the shifts and the
 * statements around them. Accounts, keys and register numbers are invented for the prototype.
 */
import { addDays, addMinutes, format, setHours, setMinutes, startOfDay, subMinutes } from 'date-fns'

import { cents } from '@/features/merged/model'
import type { SuperOrder } from '@/features/merged/types'
import { needsReceipt, PAID_BY, registerKey, SYSTEM } from '@/features/money/model'
import type { BankId, BankOperation, CompanyService, Connection, MoneyData, Payment, PayWay, Posting, Receipt, ReturnedLine, Shift } from '@/features/money/types'
import { DEMO_NOW } from '@/lib/clock'
import type { Order } from '@/types'

import { SELLER_COMPANIES } from './artboard'
import { SEED_BRANCHES } from './companies'
import { generateItems, hash } from './orderDoc'

const [TOV, VLASOV, SMOLOV] = SELLER_COMPANIES.map((c) => c.id)
const ADMIN = 'Володимир Власов'
const NO_KEY = { code: 1019, text: 'Ключ підпису не зареєстровано в податковій' }
const on = (keyEnd: string, name: string, more: Partial<Connection> = {}): Connection => ({ state: 'on', keyEnd, name, test: false, account: null, from: null, error: null, ...more })

/** the seed is one branch */
const BRANCH = SEED_BRANCHES[0].id
const connections = (): Record<string, Partial<Record<CompanyService, Connection>>> => ({
  [VLASOV]: { liqpay: on('f3a1', '', { account: 'privat' }), monopay: on('90be', '', { account: 'mono' }), privat: on('77c2', '1164', { from: '2026-09-01' }), mono: on('02d8', '5590', { from: '2026-09-01' }) },
  [SMOLOV]: { liqpay: on('7c20', '', { account: 'privat' }), monopay: on('14d8', '', { account: 'mono' }), privat: on('5e16', '2208', { from: '2026-09-01' }), mono: on('3c71', '6612', { from: '2026-09-01' }) },
  // takes no cash and no cards
  [TOV]: { privat: on('9a40', '7031', { from: '2026-09-01' }), mono: on('6b3e', '4417', { from: '2026-09-01' }) },
})

const fiscalNo = (id: string) => String(4_000_000_000 + (hash(id) % 999_983))
const by = (author: string, at: Date, reason?: string): Posting => ({ author, manual: author !== SYSTEM, at: at.toISOString(), ...(reason ? { reason } : {}) })

/** the whole order, or the one item that costs the returned sum */
const returned = (o: Order, amount: number): ReturnedLine[] =>
  generateItems(o).filter((i) => amount === Number(o.total_price) || i.price - i.discount === amount).map((i) => ({ itemId: i.id, name: i.name, quantity: i.qty, sum: cents(i.price - i.discount) }))

export function seedMoney({ orders, superOrders }: { orders: Order[]; superOrders: SuperOrder[] }): MoneyData {
  const payments: Payment[] = []
  const receipts: Receipt[] = []
  const operations: BankOperation[] = []
  const last = subMinutes(DEMO_NOW, 8)
  const conn = connections()
  const documentNo = (id: string) => String(1000 + (hash(id) % 8000))
  const account = (companyId: string, id: string): { bank: BankId; account: string } => {
    const bank: BankId = conn[companyId].mono && hash(id) % 3 === 0 ? 'mono' : 'privat'
    return { bank, account: conn[companyId][bank]!.name }
  }
  const operation = (p: Omit<BankOperation, 'externalId' | 'partyCode' | 'allocations' | 'refunds' | 'kind' | 'documentNo' | 'bank' | 'account'> & Partial<BankOperation>): BankOperation => ({
    externalId: `REF${hash(p.id)}`,
    documentNo: documentNo(p.id),
    partyCode: null,
    kind: 'income',
    allocations: [],
    refunds: [],
    ...account(p.companyId, p.id),
    ...p,
  })

  const paid = orders.filter((o) => (o.payment_status === 'paid' || o.payment_status === 'refunded') && Number(o.total_price) > 0 && !superOrders.some((s) => s.covered.includes(o.id)))
  // НР-00728 and НР-00731 belong to W-2481 (Order-Related); the super-orders go on from НР-00741
  let no = 740
  const number = () => {
    do no--
    while (no === 731 || no === 728)
    return `НР-${String(no).padStart(5, '0')}`
  }
  const receipt = (o: Order, p: Payment, at: Date, more: Partial<Receipt> = {}): Receipt => ({
    id: `${o.id}-r`,
    tag: `xprnt-${o.id}`,
    number: fiscalNo(`${o.id}-r`),
    kind: 'sale',
    state: 'done',
    companyId: o.company_id,
    branchId: o.branch_id,
    shiftId: null,
    orderId: o.id,
    method: p.method,
    amount: p.amount,
    at: at.toISOString(),
    posting: p.posting,
    error: null,
    attempts: [{ at: at.toISOString(), author: p.posting.author, ok: true }],
    sourceId: null,
    sentAt: p.posting.manual ? null : at.toISOString(),
    ...more,
  })

  let refundNo = 51
  let overpaid = false
  for (const o of paid) {
    const total = Number(o.total_price)
    const demo = o.number === 'W-2481'
    const method: PayWay = o.payment_method ?? 'cash'
    const created = new Date(o.created_at)
    const planned = addMinutes(created, method === 'bank' ? 60 * 20 : 95)
    const at = planned > last ? subMinutes(last, hash(o.id) % 40) : planned
    const online = method === 'liqpay' || method === 'monopay'
    // a transfer without the number of the order is posted by a person
    const unnamed = method === 'bank' && hash(o.number) % 6 === 0
    const who = method === 'cash' || method === 'card' ? (o.manager_name ?? ADMIN) : unnamed ? ADMIN : SYSTEM
    const p: Payment = {
      id: `${o.id}-p`,
      number: demo ? 'НР-00731' : number(),
      orderId: o.id,
      companyId: o.company_id,
      method,
      amount: total,
      at: at.toISOString(),
      externalId: online ? String(2_810_000_000 + (hash(o.number) % 9_999_999)) : method === 'bank' ? documentNo(`${o.id}-b`) : null,
      operationId: method === 'bank' ? `${o.id}-b` : null,
      posting: by(who, at),
      canceled: null,
      refunds: [],
    }
    payments.push(p)
    if (method === 'bank') {
      const extra = !overpaid && !unnamed && created < addDays(DEMO_NOW, -1) ? 900 : 0
      if (extra) overpaid = true
      operations.push(
        operation({
          id: p.operationId!,
          companyId: o.company_id,
          at: at.toISOString(),
          party: o.customer_name,
          purpose: unnamed ? 'Оплата за друковану продукцію' : `Оплата за замовлення ${o.number}`,
          amount: total + extra,
          allocations: [{ target: 'order', id: o.id, number: o.number, amount: total, paymentId: p.id, posting: p.posting }],
        }),
      )
    }
    const sale = needsReceipt(method) ? receipt(o, p, addMinutes(at, 1), demo ? { number: '4000271934' } : {}) : null
    if (sale) receipts.push(sale)
    const back = demo ? 1150 : o.payment_status === 'refunded' ? total : 0
    if (!back) continue
    const backAt = new Date(Math.min(addMinutes(at, 60 * 26).getTime(), last.getTime()))
    const posted = by(o.manager_name ?? ADMIN, backAt, demo ? 'Брак' : 'Клієнт відмовився')
    p.refunds.push({ id: `${o.id}-f`, number: `ПП-${String(demo ? 52 : refundNo--).padStart(5, '0')}`, amount: back, posting: posted })
    if (sale) receipts.push(receipt(o, p, backAt, { id: `${o.id}-rr`, tag: `xprnt-${o.id}-r`, number: demo ? '4000272210' : fiscalNo(`${o.id}-rr`), kind: 'return', amount: back, posting: posted, sourceId: sale.id, returned: returned(o, back), attempts: [{ at: backAt.toISOString(), author: posted.author, ok: true }] }))
  }
  // the canceled double of W-2481
  const w2481 = paid.find((o) => o.number === 'W-2481')
  if (w2481) {
    const at = subMinutes(last, 60)
    payments.push({ id: `${w2481.id}-d`, number: 'НР-00728', orderId: w2481.id, companyId: w2481.company_id, method: 'cash', amount: Number(w2481.total_price), at: at.toISOString(), externalId: null, operationId: null, posting: by('Ірина Кардаш', at), canceled: by(ADMIN, addMinutes(at, 11), 'Проведено помилково'), refunds: [] })
  }

  // the newest receipt of ФОП Смолов did not reach the tax office
  const broken = receipts.filter((r) => r.kind === 'sale' && r.companyId === SMOLOV && !r.posting.manual).sort((a, b) => b.at.localeCompare(a.at))[0]
  if (broken) {
    const at = new Date(broken.at)
    const tries = [6, 1, 0].map((m) => ({ at: addMinutes(at, m).toISOString(), author: SYSTEM, ok: false }))
    Object.assign(broken, { state: 'error', number: null, sentAt: null, error: NO_KEY, attempts: tries } satisfies Partial<Receipt>)
  }

  const shifts = seedShifts(receipts)

  // transfers of the super-orders
  for (const s of superOrders)
    for (const p of s.payments.filter((x) => x.method === 'bank' && s.invoice))
      operations.push(operation({ id: `${p.id}-b`, companyId: s.invoice!.companyId, at: p.at, party: s.payerName, purpose: `Оплата зг. рах. ${s.invoice!.number}`, amount: p.amount, allocations: [{ target: 'merged', id: s.number, number: s.number, amount: p.amount, paymentId: p.id, posting: by(SYSTEM, new Date(p.at)) }] }))

  // what a person has to look at: no number in the purpose
  const waiting = orders.filter((o) => o.status === 'pending' && o.payment_status === 'pending' && o.payment_method === 'bank' && !o.super_order_id)
  const [numbered, ...rest] = [...waiting.filter((o) => o.number === 'W-2492'), ...waiting.filter((o) => o.number !== 'W-2492')]
  rest.slice(0, 2).forEach((o, i) => operations.push(operation({ id: `op-new-${i}`, companyId: o.company_id, at: subMinutes(DEMO_NOW, 50 + i * 95).toISOString(), party: o.customer_name, purpose: i ? 'Оплата за буклети' : 'за листівки', amount: Number(o.total_price) })))
  operations.push(operation({ id: 'op-own', companyId: VLASOV, at: subMinutes(DEMO_NOW, 190).toISOString(), party: 'Коваленко А. С.', purpose: 'Переказ власних коштів', amount: 1500 }))

  // what LiqPay and monopay have paid out, what the print shop has spent
  for (const company of [VLASOV, SMOLOV]) {
    const day = (d: number) => addDays(startOfDay(DEMO_NOW), -d)
    for (const [method, name] of [['liqpay', 'LiqPay'], ['monopay', 'monopay']] as const)
      for (let d = 1; d <= 20; d++) {
        const of = payments.filter((p) => p.companyId === company && PAID_BY[method].includes(p.method) && !p.canceled && p.at >= day(d).toISOString() && p.at < day(d - 1).toISOString())
        if (!of.length) continue
        const gross = cents(of.reduce((n, p) => n + p.amount, 0))
        const fee = cents(gross * (method === 'liqpay' ? 0.015 : 0.013))
        const to = conn[company][method]!.account!
        const sums = (n: number) => n.toFixed(2).replace('.', ',')
        operations.push(operation({ id: `op-${name}-${company}-${d}`, companyId: company, bank: to, account: conn[company][to]!.name, at: setMinutes(setHours(day(d - 1), 10), 15).toISOString(), party: name, purpose: `Відшкодування за ${format(day(d), 'dd.MM.yyyy')}, оплат: ${of.length}, сума ${sums(gross)}, комісія ${sums(fee)}`, amount: cents(gross - fee), kind: 'payout' }))
      }
  }
  for (const [company, days, amount] of [[TOV, 0, -9260], [VLASOV, 3, -4180]] as const)
    operations.push(operation({ id: `op-paper-${company}`, companyId: company, at: setMinutes(setHours(addDays(startOfDay(DEMO_NOW), -days), 9), 40).toISOString(), party: 'ТОВ «Папір Плюс»', purpose: 'Рах. 8841, папір', amount, kind: 'expense' }))

  const incoming: BankOperation[] = [
    ...(numbered ? [operation({ id: 'op-in-1', companyId: numbered.company_id, at: subMinutes(DEMO_NOW, 4).toISOString(), party: numbered.customer_name, purpose: `Оплата за замовлення ${numbered.number}`, amount: Number(numbered.total_price) })] : []),
    operation({ id: 'op-in-2', companyId: TOV, at: subMinutes(DEMO_NOW, 2).toISOString(), party: 'Бойко Наталія Іванівна', purpose: 'за наліпки', amount: 640 }),
  ]
  const gateway = orders
    .filter((o) => ['W-2479', 'W-2491'].includes(o.number) && o.payment_status !== 'paid')
    .map((o) => ({ orderId: o.id, method: o.payment_method as 'liqpay' | 'monopay', externalId: String(2_830_000_000 + (hash(o.number) % 9_999_999)), amount: Number(o.total_price), at: subMinutes(DEMO_NOW, 25).toISOString() }))

  return {
    payments,
    receipts,
    shifts,
    operations,
    settings: {
      rules: { receiptAfterLiqpay: true, receiptAfterMonopay: true, sendReceipt: true, closeShift: true, closeAt: '23:50', allocateByNumber: true, notifyUnknown: true, pollMinutes: 5 },
      connections: conn,
      registers: {
        [registerKey({ companyId: VLASOV, branchId: BRANCH })]: on('4e7b', 'Каса №1'),
        // the failed receipt of the seed: it is repeated once the key is changed in the settings
        [registerKey({ companyId: SMOLOV, branchId: BRANCH })]: on('a913', 'Каса №2', { state: 'error', error: NO_KEY }),
      },
    },
    gateway,
    incoming,
  }
}


/** a shift per company and day; big money is taken out of the drawer in the evening */
function seedShifts(receipts: Receipt[]): Shift[] {
  const shifts: Shift[] = []
  const today = format(DEMO_NOW, 'yyyy-MM-dd')
  for (const companyId of [VLASOV, SMOLOV]) {
    const own = receipts.filter((r) => r.companyId === companyId && r.state === 'done').sort((a, b) => a.at.localeCompare(b.at))
    const days = [...new Set(own.map((r) => format(new Date(r.at), 'yyyy-MM-dd')))]
    let drawer = 0
    days.forEach((day, i) => {
      const of = own.filter((r) => format(new Date(r.at), 'yyyy-MM-dd') === day)
      const start = new Date(`${day}T00:00:00`)
      const s: Shift = { id: `shift-${companyId.slice(-1)}-${i + 1}`, companyId, branchId: BRANCH, number: i + 1, openedAt: of[0].at, closed: day === today ? null : by(SYSTEM, setMinutes(setHours(start, 23), 50)) }
      shifts.push(s)
      for (const r of of) {
        r.shiftId = s.id
        if (r.method === 'cash') drawer += r.kind === 'return' ? -r.amount : r.amount
      }
      const take = Math.floor(drawer / 1000) * 1000
      if (day === today || take < 5000) return
      drawer -= take
      const at = setMinutes(setHours(start, 23), 40)
      const id = `${s.id}-out`
      receipts.push({ id, tag: `xprnt-${id}`, number: fiscalNo(id), kind: 'cashOut', state: 'done', companyId, branchId: BRANCH, shiftId: s.id, orderId: null, method: 'cash', amount: take, at: at.toISOString(), posting: by(ADMIN, at), error: null, attempts: [{ at: at.toISOString(), author: ADMIN, ok: true }], sourceId: null, comment: 'Інкасація', sentAt: null })
    })
  }
  return shifts
}
