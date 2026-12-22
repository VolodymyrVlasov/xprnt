/**
 * Equipment option pricing — plain TS, no React (to be ported to calculator-service, Python).
 *
 *   amortisation per unit = amortCost × fx ÷ amortUnits            (both empty → 0)
 *   price on a tier       = ceil((costUah × multiplier + amort) ÷ rounding) × rounding   — always UP
 *   margin                = (price − costUah − amort) ÷ price      (0 when the price is 0)
 *
 * Amortisation is added AFTER the multiplier, with no markup, and is never shown on its own.
 * The tier is chosen by units (clicks), not by sheets.
 */
import { EPS } from '@/features/nomenclature/pricing'
import { TIERS, type FxRates } from '@/features/nomenclature/types'

import type { Currency, EquipmentOption, LengthUnits } from './types'

export { TIERS }

const rate = (fx: FxRates, c: Currency) => fx[c] ?? 1
/** drop float noise of a rounded price: 6.1000000000000005 → 6.1 */
const clean = (x: number) => Math.round(x * 1e6) / 1e6

export function amortPerUnit(amortCost: number | null, amortUnits: number | null, currency: Currency, fx: FxRates): number {
  if (!amortCost || !amortUnits || amortUnits <= 0) return 0
  return (amortCost * rate(fx, currency)) / amortUnits
}

export function optionCostUah(option: Pick<EquipmentOption, 'cost' | 'currency'>, fx: FxRates): number {
  return (option.cost || 0) * rate(fx, option.currency)
}

/** price of one unit on a tier */
export function optionTierPrice(costUah: number, multiplier: number, rounding: number, amort: number): number {
  const step = rounding > 0 ? rounding : 1
  const raw = costUah * multiplier + amort
  return clean(Math.max(0, Math.ceil(raw / step - EPS) * step)) + 0
}

/** all 11 tier prices of an option */
export function optionPrices(option: Pick<EquipmentOption, 'cost' | 'currency' | 'multipliers' | 'rounding'>, amort: number, fx: FxRates): number[] {
  const cu = optionCostUah(option, fx)
  return TIERS.map((_, i) => optionTierPrice(cu, option.multipliers[i] ?? 1, option.rounding[i] ?? 1, amort))
}

export function optionMargin(price: number, costUah: number, amort: number): number {
  return price > 0 ? (price - costUah - amort) / price : 0
}

/**
 * Units one sheet side costs by its length: the first row (sorted ascending) with lengthMm ≤ maxLengthMm.
 * No rows → 1; longer than the last row → null (the machine cannot take the sheet).
 */
export function sheetUnits(lengthMm: number, lengthUnits: LengthUnits[]): number | null {
  if (!lengthUnits.length) return 1
  const row = [...lengthUnits].sort((a, b) => a.maxLengthMm - b.maxLengthMm).find((r) => lengthMm <= r.maxLengthMm)
  return row ? row.units : null
}

/** units of an order position = sheets × units per sheet side × sides; null when the sheet is too long */
export function positionUnits(sheets: number, lengthMm: number, sides: number, lengthUnits: LengthUnits[]): number | null {
  const u = sheetUnits(lengthMm, lengthUnits)
  return u === null ? null : sheets * u * sides
}

/** index of the tier a quantity of units falls into (TIERS[i] ≤ units) */
export function tierIndex(units: number): number {
  let i = 0
  TIERS.forEach((t, k) => {
    if (units >= t) i = k
  })
  return i
}

/** false when the option has a max length and the sheet is longer */
export function optionFits(option: Pick<EquipmentOption, 'maxLengthMm'>, lengthMm: number): boolean {
  return option.maxLengthMm == null || lengthMm <= option.maxLengthMm
}
