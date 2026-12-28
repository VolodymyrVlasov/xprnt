import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ReceiptLine, ReceiptSave, StockDoc } from '@/features/stock/types'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })

type Store = typeof import('../stockStore')
let s: Store
let data: typeof import('../data/stockScan')
const P = 'podil'
const DAY = '2026-11-25'

const must = <T,>(r: import('../stockStore').Result<T>): T => {
  if (!r.ok) throw new Error(r.detail)
  return r.value
}
const refused = (r: import('../stockStore').Result<unknown>) => (r.ok ? 'ok' : r.detail)
const read = (key: string) => s.draftFromScan(data.SCAN_SAMPLES[key].reading, [data.sampleFile(key, DAY)], DAY, P, 'А')
const save = (d: StockDoc, lines: ReceiptLine[], post = true): ReceiptSave => ({ ...d.receipt!, branchId: P, comment: '', skipped: [], lines, post })
const checked = (d: StockDoc) => d.receipt!.lines.map((l) => ({ ...l, check: undefined }))
const cup = () => s.balances([P], true).find((b) => b.name === 'Чашка біла 310 мл')!

beforeEach(async () => {
  vi.resetModules()
  s = await import('../stockStore')
  await import('../officeStore')
  data = await import('../data/stockScan')
})

describe('a receipt from a document', () => {
  it('is a draft: the stock stays, prices are with the VAT, the unknown row waits', () => {
    const before = s.balances([P], true).find((b) => b.id === '1842:s0')!
    const d = read('waybill')
    expect(d).toMatchObject({ state: 'draft', receipt: { supplierId: 'sp-pmu', invoiceNo: '8907' } })
    expect(d.receipt!.lines.map((l) => [l.itemId, l.packs, l.perPack, l.price, l.check])).toEqual([
      [1842, 8, 250, 6.15, false],
      [1844, 4, 125, 8.592, false],
      [2210, 2, 30, 62, true],
    ])
    expect(s.balances([P], true).find((b) => b.id === '1842:s0')).toMatchObject({ onHand: before.onHand, costUah: before.costUah })
  })

  it('is not posted until every row is checked and has an item; then the names are remembered', () => {
    const d = read('waybill')
    expect(refused(s.saveReceipt(d.id, save(d, d.receipt!.lines), P, 'А', true))).toMatch(/перевірте рядок/)
    expect(refused(s.saveReceipt(d.id, save(d, checked(d)), P, 'А', true))).toMatch(/Виберіть позицію: Стакан/)
    const c = cup()
    const id = d.receipt!.scan!.lines[3].id
    must(s.saveReceipt(d.id, save(d, [...checked(d), { id: 'n', itemId: c.itemId, sizeId: c.sizeId, packs: 1, perPack: 36, price: 54, scanId: id }]), P, 'А', true))
    expect(cup().onHand).toBe(c.onHand + 36)
    const again = read('waybill')
    expect(again.receipt!.lines.map((l) => [l.itemId, Boolean(l.check)])).toEqual([[1842, false], [1844, false], [2210, false], [c.itemId, false]])
    expect(s.receiptView(again.id, [P], true)!.duplicate).toBe(d.number)
  })

  it('a row taken away does not hold the document', () => {
    const d = read('waybill')
    must(s.saveReceipt(d.id, { ...save(d, checked(d)), skipped: [d.receipt!.scan!.lines[3].id] }, P, 'А', true))
    expect(d.state).toBe('posted')
  })

  it('who does not see the cost sees neither the file nor the prices, and does not lose them', () => {
    const d = read('waybill')
    const v = s.receiptView(d.id, [P], false)!
    expect(v.scan).toMatchObject({ files: [], total: null })
    expect(v.scan!.lines.every((l) => l.price === null && l.sum === null)).toBe(true)
    const c = cup()
    must(s.saveReceipt(d.id, save(d, [...v.lines, { id: 'n', itemId: c.itemId, sizeId: c.sizeId, packs: 1, perPack: 36, price: null, scanId: d.receipt!.scan!.lines[3].id }], false), P, 'Б', false))
    expect(d.receipt!.lines.map((l) => l.price)).toEqual([6.15, 8.592, 62, 54])
    expect(d.receipt!.scan!.total).toBe(20809.2)
  })

  it('a waybill completes the draft of the invoice', () => {
    const invoice = read('invoice')
    expect(s.receiptView(invoice.id, [P], true)!.related).toBeNull()
    const waybill = read('photo')
    const to = s.receiptView(waybill.id, [P], true)!.related!
    expect(to).toMatchObject({ number: invoice.number, invoiceNo: '512' })
    expect(to.missing).toEqual(['Mondi ColorCopy 100 г/м² · SRA3 · 500 арк'])
    expect(must(s.mergeReceipt(waybill.id)).id).toBe(invoice.id)
    expect(s.receiptView(waybill.id, [P], true)).toBeNull()
    expect(s.receiptView(invoice.id, [P], true)).toMatchObject({ invoiceNo: '2291', related: null, scan: { kind: 'waybill', files: [{ name: 'foto-2291.jpg' }, { name: 'rakhunok-512.pdf' }] } })
    expect(invoice.comment).toMatch(/Не приїхало: Mondi ColorCopy 100/)
  })

  it('a file that could not be read leaves an empty draft with the file', () => {
    const d = s.draftFromScan(null, [data.sampleFile('photo', DAY)], DAY, P, 'А')
    expect(d.receipt).toMatchObject({ supplierId: null, lines: [], scan: { failed: true } })
  })
})
