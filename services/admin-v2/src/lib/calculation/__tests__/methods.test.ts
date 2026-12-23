import { describe, expect, it } from 'vitest'

import { CalcError } from '../interpreter'
import { contour, itemsOnSheet, realMethods, type Meta } from '../methods'
import { calculate } from '../run'

const SRA3 = { id: 'p', name: 'Папір', width: 320, height: 450, thickness: 0.1 }

describe('real methods', () => {
  it('itemsPerSheet: best of two orientations, only the given one without rotation', () => {
    expect(itemsOnSheet(152, 109, 320, 450, 2, 5, true)).toBe(6)
    // 109 × 152 as given: 2 across, 2 down
    expect(itemsOnSheet(109, 152, 320, 450, 2, 5, false)).toBe(4)
    expect(itemsOnSheet(109, 152, 320, 450, 2, 5, true)).toBe(6)
    expect(itemsOnSheet(400, 500, 320, 450, 2, 5, true)).toBe(0)
  })

  it('clicksPerSheet: sides × units of the machine by the sheet length', () => {
    const meta = new WeakMap<object, Meta>()
    const print = { id: 'cmyk44', name: 'CMYK 4+4', sides: 2 }
    meta.set(print, { lengthUnits: [{ maxLengthMm: 487, units: 1 }, { maxLengthMm: 660, units: 2 }] })
    const m = realMethods({ rotate: true, meta })
    expect(m.clicksPerSheet(print, SRA3)).toBe(2)
    expect(m.clicksPerSheet(print, { ...SRA3, height: 600 })).toBe(4)
    expect(() => m.clicksPerSheet(print, { ...SRA3, height: 700 })).toThrow(CalcError)
    // no rows → 1 unit per side
    expect(m.clicksPerSheet({ id: 'k', name: 'K', sides: 1 }, SRA3)).toBe(1)
  })

  it('contourLength: circle, rectangle, rounded corners', () => {
    expect(contour(0, 0, 50, 0)).toBeCloseTo(0.15708, 5)
    expect(contour(600, 900, 0, 0)).toBe(3)
    expect(contour(90, 50, 0, 5)).toBeCloseTo((280 - 40 + 2 * Math.PI * 5) / 1000, 9)
  })

  it('rollLength: rows from rollLayout + layout margin + load, × roll waste', () => {
    const meta = new WeakMap<object, Meta>()
    const roll = { id: 'r', name: 'Банер', width: 1000, height: 0 }
    meta.set(roll, { roll: { sideMarginMm: 5, layoutMarginMm: 20, loadMm: 70, rollWasteMm: 750, lengthM: 30 } })
    const m = realMethods({ rotate: true, meta })
    // 604 × 904 ×3: 904 across 990 → 1 per row, 3 rows of 604 = 1812 (+ 20 + 70) × 30 000 / 29 250
    expect(m.rollLength(roll, 604, 904, 3)).toBeCloseTo((1902 * 30000) / 29250 / 1000, 9)
    // without rotation the width goes across: 604 across → 1 per row, 3 × 904
    const noRot = realMethods({ rotate: false, meta })
    expect(noRot.rollLength(roll, 604, 904, 3)).toBeCloseTo(((2712 + 90) * 30000) / 29250 / 1000, 9)
    expect(() => m.rollLength(roll, 1200, 1200, 1)).toThrow(/не вміщається/)
    expect(() => m.rollLength(SRA3, 100, 100, 1)).toThrow(/не рулонний/)
  })

  it('rollLengthMixed: rows of every place, one layout margin and load', () => {
    const meta = new WeakMap<object, Meta>()
    const film = { id: 'f', name: 'Плівка DTF', width: 580, height: 0 }
    meta.set(film, { roll: { sideMarginMm: 0, layoutMarginMm: 10, loadMm: 0, rollWasteMm: 0 } })
    const m = realMethods({ rotate: true, meta })
    // 210 × 297 ×15: 2 per row (210 across), 8 rows × 297 = 2376 — or mixed rows; 100 × 100 ×15: 5 per row, 3 rows = 300
    const v = m.rollLengthMixed(film, [{ width: 210, height: 297 }, { width: 100, height: 100 }], 15) as number
    expect(v).toBeLessThanOrEqual((2376 + 300 + 10) / 1000)
    expect(v).toBeGreaterThan(0.3)
    expect(m.rollLengthMixed(film, [], 15)).toBe(0)
  })

  it('getPrice: tier price for an amount', () => {
    const meta = new WeakMap<object, Meta>()
    const cut = { id: 'kiss', name: 'Kiss-cut' }
    meta.set(cut, { prices: [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0.5] })
    const m = realMethods({ rotate: true, meta })
    expect(m.getPrice(cut, 0.4)).toBe(10)
    expect(m.getPrice(cut, 7)).toBe(9)
    expect(m.getPrice(cut, 157)).toBe(4)
    expect(m.getPrice(cut, 5000)).toBe(0.5)
    expect(() => m.getPrice(null, 1)).toThrow(/не вибрано/)
  })

  it('method errors point at the calling line', () => {
    const meta = new WeakMap<object, Meta>()
    const out = calculate({
      code: 'const result = { m: 0 };\n\nresult.m = rollLength(material, 10, 10, 1);',
      inputs: { material: SRA3 },
      methods: realMethods({ rotate: true, meta }),
      prices: {},
      divisor: 1,
    })
    expect(out.error?.line).toBe(3)
    expect(out.error?.message).toMatch(/не рулонний/)
  })
})
