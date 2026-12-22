import { describe, expect, it } from 'vitest'

import { amortPerUnit, optionCostUah, optionFits, optionMargin, optionPrices, optionTierPrice, positionUnits, sheetUnits, tierIndex, TIERS } from '../pricing'

const FX = { EUR: 55, USD: 50, UAH: 1 }
const LENGTHS = [
  { maxLengthMm: 487, units: 1 },
  { maxLengthMm: 660, units: 2 },
  { maxLengthMm: 900, units: 3 },
  { maxLengthMm: 1300, units: 4 },
]

describe('amortisation', () => {
  it('C4065: 13 200 € ÷ 2 000 000 = 0,363 ₴ per click', () => {
    expect(amortPerUnit(13200, 2_000_000, 'EUR', FX)).toBeCloseTo(0.363, 6)
  })
  it('empty → 0', () => {
    expect(amortPerUnit(null, null, 'EUR', FX)).toBe(0)
    expect(amortPerUnit(0, 0, 'EUR', FX)).toBe(0)
  })
})

describe('option prices', () => {
  it('C4065 CMYK 4+0: 0,045 EUR + amortisation', () => {
    const opt = {
      cost: 0.045,
      currency: 'EUR' as const,
      multipliers: [7.5, 5.3, 3.6, 3, 2.7, 2.3, 2, 1.8, 1.6, 1.5, 1.4],
      rounding: [1, 0.5, 0.5, 0.5, 0.5, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1],
    }
    const amort = amortPerUnit(13200, 2_000_000, 'EUR', FX)
    const prices = optionPrices(opt, amort, FX)
    expect(prices).toEqual([19, 13.5, 9.5, 8, 7.5, 6.1, 5.4, 4.9, 4.4, 4.1, 3.9])
    const cu = optionCostUah(opt, FX)
    expect(Math.round(optionMargin(prices[0], cu, amort) * 100)).toBe(85)
    expect(Math.round(optionMargin(prices[10], cu, amort) * 100)).toBe(27)
  })

  it('TM-350 Пігментний 4+0: 1,50 EUR + 4 200 € ÷ 30 000', () => {
    const opt = {
      cost: 1.5,
      currency: 'EUR' as const,
      multipliers: [4, 3.5, 3, 2.6, 2.4, 2.2, 2, 1.9, 1.8, 1.7, 1.6],
      rounding: [5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    }
    expect(optionPrices(opt, amortPerUnit(4200, 30000, 'EUR', FX), FX)).toEqual([340, 297, 256, 223, 206, 190, 173, 165, 157, 148, 140])
  })

  it('amortisation is added after the multiplier, without markup', () => {
    // 10 × 2 + 3 = 23 → step 5 → 25 (not (10 + 3) × 2 = 26 → 30)
    expect(optionTierPrice(10, 2, 5, 3)).toBe(25)
  })

  it('empty amortisation and floating-point noise', () => {
    expect(optionTierPrice(6.05, 1, 0.1, 0)).toBe(6.1)
    expect(optionTierPrice(0.3, 3, 0.1, 0)).toBe(0.9)
    expect(optionTierPrice(0, 7.5, 1, 0)).toBe(0)
    expect(Object.is(optionTierPrice(0, 1, 1, 0), -0)).toBe(false)
  })

  it('margin is 0 when the price is 0', () => {
    expect(optionMargin(0, 1, 1)).toBe(0)
  })
})

describe('units by sheet length', () => {
  it('first row the sheet fits into', () => {
    expect(sheetUnits(487, LENGTHS)).toBe(1)
    expect(sheetUnits(488, LENGTHS)).toBe(2)
    expect(sheetUnits(1300, LENGTHS)).toBe(4)
    expect(sheetUnits(1301, LENGTHS)).toBeNull()
  })
  it('rows are sorted before lookup; no rows → 1', () => {
    expect(sheetUnits(700, [...LENGTHS].reverse())).toBe(3)
    expect(sheetUnits(5000, [])).toBe(1)
  })
  it('10 sheets 330 × 1300, one side → 40 units → tier 40+', () => {
    const units = positionUnits(10, 1300, 1, LENGTHS)
    expect(units).toBe(40)
    expect(TIERS[tierIndex(units!)]).toBe(40)
    expect(TIERS[tierIndex(39)]).toBe(20)
    expect(positionUnits(10, 1301, 1, LENGTHS)).toBeNull()
  })
})

describe('option max length', () => {
  it('an option limited to 487 mm', () => {
    expect(optionFits({ maxLengthMm: 487 }, 487)).toBe(true)
    expect(optionFits({ maxLengthMm: 487 }, 660)).toBe(false)
    expect(optionFits({ maxLengthMm: null }, 1300)).toBe(true)
  })
})
