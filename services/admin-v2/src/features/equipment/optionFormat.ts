/** How an option reads in the card's list and in the panel. */
import { nNum } from '@/features/nomenclature/format'
import type { FxRates } from '@/features/nomenclature/types'

import { num, type OptionDraft } from './draft'
import { optionCostUah, optionTierPrice, TIERS } from './pricing'
import type { CutType } from './types'

export const CUT_LABEL: Record<CutType, string> = { kiss: 'Kiss-cut', die: 'Die-cut', pack: 'Стікерпак' }
export const sidesLabel = (sides: number | null) => (sides === 1 ? '1 сторона' : sides === 2 ? '2 сторони' : null)

/** the 11 prices: the server's ones when the cost is hidden, otherwise counted from the typed text */
export function tierPrices(o: OptionDraft, amort: number, fx: FxRates): (number | null)[] {
  if (o.prices) return o.prices
  const c = num(o.cost)
  if (!Number.isFinite(c)) return TIERS.map(() => null)
  const cu = optionCostUah({ cost: c, currency: o.currency }, fx)
  return TIERS.map((_, i) => {
    const m = num(o.multipliers[i])
    const r = num(o.rounding[i])
    return m > 0 && r > 0 ? optionTierPrice(cu, m, r, amort) : null
  })
}

export function priceRange(o: OptionDraft, amort: number, fx: FxRates) {
  const valid = tierPrices(o, amort, fx).filter((x): x is number => x !== null)
  return valid.length ? `${nNum(Math.min(...valid), 2)}–${nNum(Math.max(...valid), 2)} ₴` : '—'
}
