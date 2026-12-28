import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ReceiptSave } from '@/features/stock/types'
import type { OrderStatus } from '@/types'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })

type Store = typeof import('../stockStore')
let s: Store
let db: (typeof import('../db'))['db']
let nom: (typeof import('../nomenclatureStore'))['nomState']
let demo: typeof import('../demoBranch')

const must = <T,>(r: import('../stockStore').Result<T>): T => {
  if (!r.ok) throw new Error(r.detail)
  return r.value
}
const refused = (r: import('../stockStore').Result<unknown>) => (r.ok ? 'ok' : r.detail)
const P = 'podil'
const row = (id: string, branches = [P]) => s.balances(branches, true).find((b) => b.id === id)!
const order = (status: OrderStatus, id: string) => db.orders.find((o) => o.status === status && db.items[o.id] === undefined && s.materialsToAsk({ ...o, status: 'printing' }).some((m) => m.balanceId === id))!
const PAPER = '1806:s0'
const FILM = '2210:w610'
const receipt = (p: Partial<ReceiptSave> = {}): ReceiptSave => ({ branchId: null, supplierId: 'sp-pmu', invoiceNo: '77', date: '2026-11-25', updateCost: true, comment: '', post: true, lines: [{ id: 'a', itemId: 1842, sizeId: 's0', packs: 4, perPack: 250, price: 6.6 }], ...p })

beforeEach(async () => {
  vi.resetModules()
  s = await import('../stockStore')
  db = (await import('../db')).db
  nom = (await import('../nomenclatureStore')).nomState
  demo = await import('../demoBranch')
})

describe('balances', () => {
  it('available = on hand − reserve, the value is only for the admin, works are not on the stock', () => {
    const all = s.balances([P], true)
    for (const b of all) expect([b.id, b.available]).toEqual([b.id, Math.round((b.onHand - b.reserved) * 100) / 100])
    expect(all.some((b) => b.reserved > 0)).toBe(true)
    expect(all.some((b) => ['g-crease', 'g-press', 'g-cutformat', 'g-client'].includes(b.groupId))).toBe(false)
    expect(row(FILM).value).toBeCloseTo(30.82 * 0.61 * 60.5, 1)
    expect(s.balances([P], false).every((b) => b.value === null && b.costUah === null)).toBe(true)
  })

  it('an order reserves from «Очікує», is written off at «Готово» and comes back with a step back', () => {
    const before = row(PAPER)
    const o = order('pending', PAPER)
    const qty = s.materialsToAsk({ ...o, status: 'printing' }).find((m) => m.balanceId === PAPER)!.qty
    o.status = 'calculation'
    expect(row(PAPER).reserved).toBe(before.reserved - qty)
    o.status = 'done'
    expect([row(PAPER).onHand, row(PAPER).available]).toEqual([before.onHand - qty, before.available])
    expect(s.documents([P], true).find((d) => d.number === o.number)).toMatchObject({ type: 'order', state: 'posted', author: 'Система' })
    o.status = 'postprint'
    expect([row(PAPER).onHand, row(PAPER).reserved]).toEqual([before.onHand, before.reserved])
    expect(s.documents([P], true).find((d) => d.number === o.number)!.state).toBe('canceled')
  })

  it('cancelled on the press: only what is really gone is written off', () => {
    const o = order('pending', PAPER)
    const { onHand } = row(PAPER)
    o.status = 'printing'
    const [m] = s.materialsToAsk(o).filter((x) => x.balanceId === PAPER)
    expect(refused(s.writeOffCanceled(o, [{ balanceId: PAPER, qty: m.qty + 1 }]))).toMatch(/Перевірте/)
    must(s.writeOffCanceled(o, [{ balanceId: PAPER, qty: 1 }]))
    o.status = 'canceled'
    expect(row(PAPER).onHand).toBe(onHand - 1)
  })
})

describe('receipt', () => {
  it('posting adds the goods and updates the cost; cancelling returns both', () => {
    const before = row('1842:s0')
    const d = must(s.saveReceipt(null, receipt(), P, 'А', true))
    expect(row('1842:s0')).toMatchObject({ onHand: before.onHand + 1000, costUah: 6.6, perPack: 250 })
    expect(s.duplicateOf('sp-pmu', '77')).toBe(d.number)
    must(s.cancelDocument(d.id, 'А', true))
    expect(row('1842:s0')).toMatchObject({ onHand: before.onHand, costUah: before.costUah })
    expect(s.movementsOf(1842).slice(0, 2).map((m) => m.delta)).toEqual([-1000, 1000])
  })

  it('a draft changes nothing, prices of others are kept, only the admin posts', () => {
    const before = row('1842:s0').onHand
    const d = must(s.saveReceipt(null, receipt({ post: false }), P, 'А', true))
    must(s.saveReceipt(d.id, receipt({ post: false, lines: [{ ...receipt().lines[0], packs: 5, price: null }] }), P, 'Б', false))
    expect(d.receipt!.lines[0]).toMatchObject({ packs: 5, price: 6.6 })
    expect(row('1842:s0').onHand).toBe(before)
    expect(refused(s.saveReceipt(d.id, receipt(), P, 'Б', false))).toMatch(/адміністратор/)
  })

  it('every roll gets its number; a used one keeps the receipt', () => {
    const d = must(s.saveReceipt(null, receipt({ updateCost: false, lines: [{ id: 'a', itemId: 2210, sizeId: 'w610', packs: 2, perPack: 30, price: 60 }] }), P, 'А', true))
    const rolls = d.lines.map((l) => l.roll!)
    expect(new Set(rolls).size).toBe(2)
    expect(row(FILM).onHand).toBe(90.82)
    // 60 ₴/m² × 0,61 m × 60 m.p.
    expect(s.documents([P], true).find((x) => x.id === d.id)!.amount).toBe(2196)
    must(s.writeOff({ branchId: null, balanceId: FILM, roll: rolls[0], qty: 1.5, reason: 'Брак', comment: '' }, P, 'А'))
    expect(refused(s.cancelDocument(d.id, 'А', true))).toMatch(/СП-32/)
  })
})

it('write-off: not more than there is, «Інше» needs a comment', () => {
  const b = { branchId: null, balanceId: PAPER, roll: null, qty: 5, reason: 'Брак', comment: '' }
  const { onHand } = row(PAPER)
  expect(refused(s.writeOff({ ...b, qty: onHand + 1 }, P, 'А'))).toMatch(/стільки немає/)
  expect(refused(s.writeOff({ ...b, reason: 'Інше' }, P, 'А'))).toMatch(/коментар/)
  must(s.writeOff(b, P, 'А'))
  expect(row(PAPER).onHand).toBe(onHand - 5)
})

describe('count', () => {
  const start = () => must(s.startCount({ branchId: null, scope: 'items', groupIds: [], balanceIds: ['1819:s0', FILM], showBook: true }, P, 'А'))

  it('printed orders are not a shortage; movements after the fact do not spoil the difference', () => {
    const o = order('pending', PAPER)
    o.status = 'printed'
    s.stockState.docs = s.stockState.docs.filter((d) => d.state !== 'counting')
    const d = must(s.startCount({ branchId: null, scope: 'items', groupIds: [], balanceIds: [PAPER], showBook: true }, P, 'А'))
    const [r] = s.countView(d.id, [P], true)!.rows
    expect(r.inWork).toBeGreaterThan(0)
    must(s.setFact(d.id, r.id, { text: `${r.expected! - 7}` }, 'Діана'))
    const { onHand } = row(PAPER)
    o.status = 'done'
    must(s.writeOff({ branchId: null, balanceId: PAPER, roll: null, qty: 3, reason: 'Брак', comment: '' }, P, 'А'))
    const now = row(PAPER).onHand
    expect(now).toBeLessThan(onHand - 3)
    expect(s.countView(d.id, [P], true)!.rows[0].diff).toBe(-7)
    must(s.postCount(d.id, 'А'))
    expect(row(PAPER).onHand).toBe(now - 7)
  })

  it('rolls are counted one by one, what is not counted stays, an item is in one open count', () => {
    const d = start()
    const rows = s.countView(d.id, [P], true)!.rows
    expect(rows.map((r) => r.roll)).toEqual([null, 'R-0412', 'R-0431'])
    expect(refused(s.startCount({ branchId: null, scope: 'all', groupIds: [], balanceIds: [], showBook: true }, P, 'А'))).toMatch(/уже рахують/)
    expect(refused(s.setFact(d.id, rows[2].id, { text: 'багато' }, 'А'))).toMatch(/число/)
    must(s.setFact(d.id, rows[2].id, { text: '29,5' }, 'А'))
    const paper = row('1819:s0').onHand
    must(s.postCount(d.id, 'А'))
    expect([row(FILM).onHand, row('1819:s0').onHand]).toEqual([30.32, paper])
  })

  it('a blind count hides the books from everyone but the admin', () => {
    const d = must(s.startCount({ branchId: null, scope: 'items', groupIds: [], balanceIds: ['1819:s0'], showBook: false }, P, 'А'))
    expect(s.countView(d.id, [P], false)!.rows[0]).toMatchObject({ book: null, expected: null })
    expect(s.countView(d.id, [P], true)!.rows[0].book).toBeGreaterThan(0)
  })
})

describe('two branches', () => {
  const B = 'obolon'
  const send = (lines: Array<{ id: string; itemId: number; sizeId: string; roll: string | null; qty: number }>) => must(s.saveTransfer(null, { fromBranchId: P, toBranchId: B, comment: '', send: true, lines }, 'А'))

  it('goods on the way are nobody’s; a shortage becomes a write-off', () => {
    demo.addDemoBranch()
    const before = row('1819:s0', [P, B])
    const d = send([{ id: 'x', itemId: 1819, sizeId: 's0', roll: null, qty: 100 }])
    expect(row('1819:s0', [P, B])).toMatchObject({ onHand: before.onHand - 100, inTransit: 100, byBranch: { [P]: before.onHand - 100, [B]: 0 } })
    expect(refused(s.acceptTransfer(d.id, { x: 101 }, 'Б'))).toMatch(/більше/)
    must(s.acceptTransfer(d.id, { x: 90 }, 'Б'))
    expect(row('1819:s0', [P, B])).toMatchObject({ onHand: before.onHand - 10, inTransit: 0, byBranch: { [P]: before.onHand - 100, [B]: 90 } })
    expect(s.documents([B], true).find((x) => x.number === d.transfer!.lossNo)!.summary).toMatch(/Втрачено в дорозі/)
  })

  it('a roll moves whole and comes back when the transfer is cancelled', () => {
    demo.addDemoBranch()
    const roll = { id: 'x', itemId: 2210, sizeId: 'w610', roll: 'R-0431', qty: 30 }
    const d = send([roll])
    expect(row(FILM, [P]).onHand).toBe(0.82)
    must(s.cancelTransfer(d.id, 'А'))
    expect(row(FILM, [P]).onHand).toBe(30.82)
    must(s.acceptTransfer(send([roll]).id, { x: 30 }, 'Б'))
    expect([row(FILM, [P]).onHand, row(FILM, [B]).onHand]).toEqual([0.82, 30])
    // a removed branch leaves its stock to the first one
    demo.removeDemoBranch()
    expect(row(FILM).onHand).toBe(30.82)
  })

  it('the material of an order goes from the branch that makes it', () => {
    demo.addDemoBranch()
    must(s.acceptTransfer(send([{ id: 'x', itemId: 1806, sizeId: 's0', roll: null, qty: 400 }]).id, { x: 400 }, 'Б'))
    const o = order('pending', PAPER)
    o.production_branch_id = B
    const main = row(PAPER).onHand
    o.status = 'done'
    expect(row(PAPER).onHand).toBe(main)
    expect(row(PAPER, [B]).onHand).toBeLessThan(400)
  })
})

it('the movement of an item ends with its present balance', () => {
  for (const id of [1806, 2210, 1844]) {
    const last = s.movementsOf(id).find((m) => m.rest !== null)!
    const b = s.balances([P], true).filter((x) => x.itemId === id)
    expect(b.some((x) => x.onHand === last.rest || x.rolls.some((r) => r.restMp === last.rest))).toBe(true)
  }
  expect(nom.items.length).toBeGreaterThan(0)
})
