/**
 * Nomenclature pricing — plain TS, no React (to be ported to calculator-service, Python).
 *
 * sale price on a tier = ceil(costUah × mult / round) × round — always rounded UP.
 * costUah = cost.value × fx rate of its currency.
 */
import type { Cost, FxRates, Tier } from './types'

/** float noise guard: 6.05 × 4.1 / 5 must not become 4.961000000000001 → 5 */
export const EPS = 1e-9

export function costUah(cost: Cost, fx: FxRates): number {
  return cost.value * (fx[cost.currency] ?? 1)
}

export function tierPrice(cost: number, tier: Tier): number {
  const round = tier.round > 0 ? tier.round : 1
  // `+ 0` turns −0 (cost 0) into 0
  return Math.max(0, Math.ceil((cost * tier.mult) / round - EPS) * round) + 0
}

export function tierPrices(cost: number, tiers: Tier[]): number[] {
  return tiers.map((t) => tierPrice(cost, t))
}

/** (price − cost) ÷ price; 0 when the price is 0 */
export function margin(price: number, cost: number): number {
  return price > 0 ? (price - cost) / price : 0
}

/** k = roll length ÷ (roll length − waste per roll): 30 m, 750 mm → 1.0256 */
export function kRoll(lengthMm: number, wasteMm: number): number {
  if (lengthMm <= 0 || wasteMm <= 0 || wasteMm >= lengthMm) return 1
  return lengthMm / (lengthMm - wasteMm)
}
