import { describe, expect, it } from 'vitest'

import { costChanges, countSummary, lineQty, lineSum, parseFact, priceFromSum, pricedQty, validQty } from '../model'
import type { Balance, CountRow, ReceiptLine } from '../types'

const line = (p: Partial<ReceiptLine> = {}): ReceiptLine => ({ id: 'l1', itemId: 1, sizeId: 's', packs: 2, perPack: 30, price: 62, ...p })
const sheet = { id: '1:s', itemId: 1, sizeId: 's', name: 'Папір', unit: 'sheet', areaWidth: null, costUah: 60.5 } as unknown as Balance
const roll = { ...sheet, unit: 'mp', areaWidth: 610 } as unknown as Balance

describe('stock model', () => {
  it('a fact may be typed as packs', () => {
    expect(parseFact('3*250+120')).toBe(870)
    expect(parseFact('12,5')).toBe(12.5)
    expect(parseFact('')).toBeNull()
    expect(parseFact('3*')).toBeNull()
    expect(parseFact('abc')).toBeNull()
  })

  it('sheets are whole, metres are not', () => {
    expect(validQty(2.5, 'sheet')).toBe(false)
    expect(validQty(2.5, 'mp')).toBe(true)
  })

  it('a roll is priced by the square metre', () => {
    expect(lineQty(line())).toBe(60)
    expect(pricedQty(line(), roll)).toBeCloseTo(36.6)
    expect(lineSum(line(), roll)).toBeCloseTo(2269.2)
    expect(priceFromSum(2269.2, line(), roll)).toBeCloseTo(62)
  })

  it('the cost changes only where the price is another one', () => {
    expect(costChanges([line()], () => sheet).map((c) => [c.from, c.to])).toEqual([[60.5, 62]])
    expect(costChanges([line({ price: 60.5 })], () => sheet)).toEqual([])
  })

  it('the summary of a count', () => {
    const rows = [
      { fact: 5, diff: -5, amount: -50 },
      { fact: 7, diff: 2, amount: 20 },
      { fact: 1, diff: 0, amount: 0 },
      { fact: null, diff: null, amount: null },
    ] as unknown as CountRow[]
    expect(countSummary(rows)).toMatchObject({ total: 4, counted: 3, same: 1, shortage: -50, surplus: 20 })
  })
})
