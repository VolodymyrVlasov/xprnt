import { describe, expect, it } from 'vitest'

import { fromScan, lineSum, openScanLines, packOf, vatFactor } from '../model'
import type { Balance, ReceiptScan, ScanLine } from '../types'

const row = (p: Partial<ScanLine>): ScanLine => ({ id: 's1', text: 'Папір', unit: 'пач', qty: 8, price: 1281.25, sum: 10250, ...p })
const sheet = { unit: 'sheet', areaWidth: null, perPack: null, carrier: 'sheet' } as unknown as Balance
const roll = { unit: 'mp', areaWidth: 610, perPack: 30, carrier: 'roll' } as unknown as Balance
const noVat = vatFactor({ withVat: false, vatRate: 20 })

describe('a recognised document', () => {
  it('finds the size of a pack in the text, not the density or the format', () => {
    expect(packOf('Папір Color Copy 200 г/м2 SRA3, пач. 250 арк', 'sheet')).toBe(250)
    expect(packOf('Папір мат. 180 г, 0,610×30 м', 'mp')).toBe(30)
    expect(packOf('Папір 200 г/м2, 320х450 мм', 'mp')).toBeNull()
    expect(packOf('Папір 200 г/м2 SRA3', 'sheet')).toBeNull()
  })

  it('the cost is with the VAT, the sum of the row stays', () => {
    const x = fromScan(row({ text: 'пач. 250 арк' }), sheet, noVat)
    expect(x).toEqual({ packs: 8, perPack: 250, price: 6.15, sure: true })
    expect(lineSum(x, sheet)).toBe(12300)
    expect(fromScan(row({ text: 'пач. 250 арк' }), sheet, vatFactor({ withVat: true, vatRate: 20 })).price).toBe(5.125)
  })

  it('a roll is priced by the square metre, also when it is sold by metres or m²', () => {
    expect(fromScan(row({ text: '0,610×30 м', unit: 'рул', qty: 2, sum: 1891 }), roll, noVat)).toMatchObject({ packs: 2, perPack: 30, price: 62 })
    expect(fromScan(row({ unit: 'м²', qty: 36.6, sum: 1891 }), roll, noVat)).toMatchObject({ packs: 2, perPack: 30, price: 62 })
    expect(fromScan(row({ unit: 'м', qty: 45, sum: 1000 }), roll, 1)).toMatchObject({ packs: 1, perPack: 45, sure: false })
  })

  it('what the pack holds: the last receipt first; unknown is asked', () => {
    expect(fromScan(row({ text: 'пач. 250 арк' }), sheet, 1, 500).perPack).toBe(500)
    expect(fromScan(row({}), sheet, 1)).toMatchObject({ perPack: 0, price: null, sure: false })
    expect(fromScan(row({ unit: 'арк', qty: 750 }), { ...sheet, perPack: 250 }, 1)).toMatchObject({ packs: 3, perPack: 250, sure: true })
    expect(fromScan(row({ unit: 'кг', qty: 12 }), sheet, 1).sure).toBe(false)
  })

  it('open rows: neither placed nor taken away', () => {
    const scan = { lines: [row({ id: 'a' }), row({ id: 'b' }), row({ id: 'c' })], skipped: ['b'] } as unknown as ReceiptScan
    expect(openScanLines(scan, [{ scanId: 'a' }]).map((l) => l.id)).toEqual(['c'])
    expect(openScanLines(null, [])).toEqual([])
  })
})
