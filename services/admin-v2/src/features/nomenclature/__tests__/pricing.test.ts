import { describe, expect, it } from 'vitest'

import { costUah, kRoll, margin, tierPrice, tierPrices } from '../pricing'

const FX = { EUR: 55, USD: 50, UAH: 1 }
const MONDI = {
  mult: [4.1, 3.1, 2.1, 1.8, 1.8, 1.3, 1.3, 1.3, 1.3, 1.3, 1.3],
  round: [5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
}
const mondiTiers = MONDI.mult.map((mult, i) => ({ mult, round: MONDI.round[i] }))

describe('pricing', () => {
  it('converts the cost to ₴ by the fx rate', () => {
    expect(costUah({ value: 0.11, currency: 'EUR' }, FX)).toBeCloseTo(6.05, 10)
    expect(costUah({ value: 2, currency: 'USD' }, FX)).toBe(100)
    expect(costUah({ value: 7, currency: 'UAH' }, FX)).toBe(7)
  })

  it('Mondi ColorCopy 200 г/м²: 0,110 EUR → 1+ = 25, 5+ = 19, 10+ = 13', () => {
    const cost = costUah({ value: 0.11, currency: 'EUR' }, FX)
    const prices = tierPrices(cost, mondiTiers)
    expect(prices.slice(0, 3)).toEqual([25, 19, 13])
    expect(prices).toEqual([25, 19, 13, 11, 11, 8, 8, 8, 8, 8, 8])
  })

  it('always rounds up, never down', () => {
    expect(tierPrice(10, { mult: 1, round: 5 })).toBe(10)
    expect(tierPrice(10.01, { mult: 1, round: 5 })).toBe(15)
    expect(tierPrice(34.1, { mult: 3, round: 10 })).toBe(110)
  })

  it('margin = (price − cost) ÷ price', () => {
    expect(margin(25, 6.05)).toBeCloseTo(0.758, 3)
    expect(margin(0, 5)).toBe(0)
  })

  it('kRoll(30000, 750) ≈ 1.0256', () => {
    expect(kRoll(30000, 750)).toBeCloseTo(1.0256, 4)
    expect(kRoll(30000, 0)).toBe(1)
  })
})
