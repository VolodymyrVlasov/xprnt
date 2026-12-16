/**
 * Roll layout — plain TS, no React (to be ported to calculator-service, Python).
 *
 * Items are placed edge to edge in rows across the roll, in two orientations:
 *   A — long side across:  perRowA = ⌊(width − 2·side) ÷ long⌋, row length = short
 *   B — short side across: perRowB = ⌊(width − 2·side) ÷ short⌋, row length = long
 * All nA, nB ≥ 0 with nA·perRowA + nB·perRowB ≥ qty are tried; the minimal nA·short + nB·long wins
 * (tie → fewer rows). layout = rows + layout margin; session = layout + load.
 *
 * Plotter stickers: the calculator first lays stickers onto sheets of the format chosen in the product
 * (e.g. SRA3+ 330 × 487) and then passes that sheet size here.
 */
import { kRoll } from './pricing'

export interface LayoutRoll {
  width: number
  /** roll length (m) — for the area with the roll waste coefficient */
  lengthM?: number
}

export interface LayoutParams {
  sideMarginMm: number
  layoutMarginMm: number
  loadMm: number
  /** for the roll waste coefficient (optional) */
  rollWasteMm?: number
}

export interface LayoutSize {
  w: number
  h: number
}

export interface RollLayout {
  fits: boolean
  nA: number
  nB: number
  perRowA: number
  perRowB: number
  layoutLengthMm: number
  sessionLengthMm: number
  /** width × session × kRoll, m² */
  areaM2: number
}

const NO_FIT = (perRowA: number, perRowB: number): RollLayout => ({
  fits: false,
  nA: 0,
  nB: 0,
  perRowA,
  perRowB,
  layoutLengthMm: 0,
  sessionLengthMm: 0,
  areaM2: 0,
})

export function rollLayout(roll: LayoutRoll, params: LayoutParams, size: LayoutSize, qty: number): RollLayout {
  const long = Math.max(size.w, size.h)
  const short = Math.min(size.w, size.h)
  const usable = roll.width - 2 * params.sideMarginMm
  const perRowA = long > 0 && usable > 0 ? Math.floor(usable / long) : 0
  const perRowB = short > 0 && usable > 0 ? Math.floor(usable / short) : 0
  if (perRowA === 0 && perRowB === 0) return NO_FIT(perRowA, perRowB)

  const need = Math.max(0, Math.ceil(qty))
  const maxA = perRowA > 0 ? Math.ceil(need / perRowA) : 0
  const maxB = perRowB > 0 ? Math.ceil(need / perRowB) : 0

  let best: { nA: number; nB: number; len: number } | null = null
  for (let nA = 0; nA <= maxA; nA++) {
    // the fewest B rows that cover the rest
    const rest = need - nA * perRowA
    let nB = 0
    if (rest > 0) {
      if (perRowB === 0) continue
      nB = Math.ceil(rest / perRowB)
      if (nB > maxB) continue
    }
    const len = nA * short + nB * long
    if (!best || len < best.len || (len === best.len && nA + nB < best.nA + best.nB)) best = { nA, nB, len }
  }
  if (!best) return NO_FIT(perRowA, perRowB)

  const layoutLengthMm = best.len + params.layoutMarginMm
  const sessionLengthMm = layoutLengthMm + params.loadMm
  const k = roll.lengthM && params.rollWasteMm ? kRoll(roll.lengthM * 1000, params.rollWasteMm) : 1
  return {
    fits: true,
    nA: best.nA,
    nB: best.nB,
    perRowA,
    perRowB,
    layoutLengthMm,
    sessionLengthMm,
    areaM2: (roll.width * sessionLengthMm * k) / 1e6,
  }
}

export interface StockRoll extends LayoutRoll {
  /** running metres in stock for this width */
  restMp: number
}

export type ChooseRollResult<R extends StockRoll> =
  | { roll: R; layout: RollLayout }
  | { error: 'не вміщається' | 'немає залишку' }

/**
 * First roll by priority where the item fits (in at least one orientation) and the stock covers the session;
 * otherwise «не вміщається» (no roll is wide enough) or «немає залишку».
 */
export function chooseRoll<R extends StockRoll>(rollsByPriority: R[], params: LayoutParams, size: LayoutSize, qty: number): ChooseRollResult<R> {
  let anyFits = false
  for (const roll of rollsByPriority) {
    const layout = rollLayout(roll, params, size, qty)
    if (!layout.fits) continue
    anyFits = true
    if (roll.restMp * 1000 >= layout.sessionLengthMm) return { roll, layout }
  }
  return { error: anyFits ? 'немає залишку' : 'не вміщається' }
}
