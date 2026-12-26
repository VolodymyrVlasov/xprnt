/**
 * Methods of the calculation code (specs/16-cnst-formulas.md, «Методи»). Plain TS, no React.
 *
 * Objects passed to the code (material, print, extra nomenclature…) carry only what the code may read.
 * What the methods need besides that (machine length units, roll waste, tier prices) sits in `meta`,
 * keyed by the same object, so the code never sees it.
 */
import { sheetUnits, tierIndex } from '@/features/equipment/pricing'
import type { LengthUnits } from '@/features/equipment/types'
import { kRoll } from '@/features/nomenclature/pricing'
import { rollLayout, type LayoutParams } from '@/features/nomenclature/rollLayout'

import { CalcError, isObj, type Obj, type Value } from './interpreter'

export interface RollMeta extends LayoutParams {
  /** roll length (m) — for the roll waste coefficient */
  lengthM?: number
}

export interface Meta {
  /** print option: «Одиниць за довжиною аркуша» of its machine */
  lengthUnits?: LengthUnits[]
  /** roll material: waste parameters of its group / item */
  roll?: RollMeta
  /** item or option: 11 tier prices */
  prices?: number[]
}

export interface MethodContext {
  /** tech.rotate — may an item lie on the sheet / roll turned by 90° */
  rotate: boolean
  meta: WeakMap<object, Meta>
}

export type Methods = Record<string, (...args: Value[]) => Value>

const num = (v: Value, method: string, arg: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new CalcError(`${method}: ${arg} — має бути числом`)
  return v
}

const obj = (v: Value, method: string, arg: string): Obj => {
  if (!isObj(v)) throw new CalcError(`${method}: ${arg} не вибрано`)
  return v
}

/** items along one side: n items and n − 1 gaps fit into `usable` */
const fit = (usable: number, size: number, gap: number) => (size > 0 && usable >= size ? Math.floor((usable + gap) / (size + gap)) : 0)

/** Items on a sheet: columns × rows, w × h — the item as it lies on the sheet (may be turned by 90°). */
export interface Placement {
  cols: number
  rows: number
  w: number
  h: number
}

/** The better of the two orientations (only the given one when rotating is not allowed). */
export function placeOnSheet(w: number, h: number, sheetW: number, sheetH: number, gap: number, margin: number, rotate: boolean): Placement {
  const uw = sheetW - 2 * margin
  const uh = sheetH - 2 * margin
  const a: Placement = { cols: fit(uw, w, gap), rows: fit(uh, h, gap), w, h }
  if (!rotate) return a
  const b: Placement = { cols: fit(uw, h, gap), rows: fit(uh, w, gap), w: h, h: w }
  return b.cols * b.rows > a.cols * a.rows ? b : a
}

/** A solid grid: items side by side share one cut line, the bleed is only around the whole block. */
export const placeGrid = (w: number, h: number, sheetW: number, sheetH: number, bleed: number, margin: number, rotate: boolean): Placement => placeOnSheet(w, h, sheetW, sheetH, 0, margin + bleed, rotate)

export function itemsOnSheet(w: number, h: number, sheetW: number, sheetH: number, gap: number, margin: number, rotate: boolean): number {
  const p = placeOnSheet(w, h, sheetW, sheetH, gap, margin, rotate)
  return p.cols * p.rows
}

/** Contour of one item, m: a circle by the diameter, otherwise a rectangle with rounded corners. */
export function contour(width: number, height: number, diameter: number, radius: number): number {
  if (diameter > 0) return (Math.PI * diameter) / 1000
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  return (2 * (width + height) - 8 * r + 2 * Math.PI * r) / 1000
}

/** Rows of one size on a roll, mm: both orientations when rotating is allowed (rollLayout), otherwise the width across. */
function rowsLength(rollWidth: number, roll: RollMeta, w: number, h: number, amount: number, rotate: boolean): number | null {
  if (rotate) {
    const l = rollLayout({ width: rollWidth }, { ...roll, layoutMarginMm: 0, loadMm: 0 }, { w, h }, amount)
    return l.fits ? l.layoutLengthMm : null
  }
  const perRow = w > 0 ? Math.floor((rollWidth - 2 * roll.sideMarginMm) / w) : 0
  if (perRow <= 0) return null
  return Math.ceil(Math.max(0, amount) / perRow) * h
}

export function realMethods(ctx: MethodContext): Methods {
  const meta = (o: Obj) => ctx.meta.get(o) ?? {}
  const rollOf = (material: Obj, method: string): RollMeta => {
    const r = meta(material).roll
    if (!r) throw new CalcError(`${method}: ${String(material.name ?? 'матеріал')} — не рулонний матеріал`)
    return r
  }
  /** metres with the layout margin, the load and the roll waste coefficient */
  const withWaste = (rowsMm: number, roll: RollMeta) => ((rowsMm + roll.layoutMarginMm + roll.loadMm) * (roll.lengthM && roll.rollWasteMm ? kRoll(roll.lengthM * 1000, roll.rollWasteMm) : 1)) / 1000

  return {
    itemsPerSheet(width, height, material, gap, margin) {
      const m = obj(material, 'itemsPerSheet', 'матеріал')
      return itemsOnSheet(
        num(width, 'itemsPerSheet', 'ширина'),
        num(height, 'itemsPerSheet', 'висота'),
        num(m.width, 'itemsPerSheet', 'material.width'),
        num(m.height, 'itemsPerSheet', 'material.height'),
        num(gap, 'itemsPerSheet', 'gap'),
        num(margin, 'itemsPerSheet', 'margin'),
        ctx.rotate,
      )
    },
    gridPerSheet(width, height, material, bleed, margin) {
      const m = obj(material, 'gridPerSheet', 'матеріал')
      const g = placeGrid(
        num(width, 'gridPerSheet', 'ширина'),
        num(height, 'gridPerSheet', 'висота'),
        num(m.width, 'gridPerSheet', 'material.width'),
        num(m.height, 'gridPerSheet', 'material.height'),
        num(bleed, 'gridPerSheet', 'bleed'),
        num(margin, 'gridPerSheet', 'margin'),
        ctx.rotate,
      )
      return { columns: g.cols, rows: g.rows, width: g.w, height: g.h }
    },
    clicksPerSheet(print, material) {
      const p = obj(print, 'clicksPerSheet', 'друк')
      const m = obj(material, 'clicksPerSheet', 'матеріал')
      const length = Math.max(num(m.width, 'clicksPerSheet', 'material.width'), num(m.height, 'clicksPerSheet', 'material.height'))
      const units = sheetUnits(length, meta(p).lengthUnits ?? [])
      if (units === null) throw new CalcError(`clicksPerSheet: аркуш ${length} мм задовгий для «${String(p.name)}»`)
      return num(p.sides, 'clicksPerSheet', 'print.sides') * units
    },
    contourLength(width, height, diameter, radius) {
      return contour(num(width, 'contourLength', 'ширина'), num(height, 'contourLength', 'висота'), num(diameter, 'contourLength', 'діаметр'), num(radius, 'contourLength', 'радіус'))
    },
    rollLength(material, width, height, amount) {
      const m = obj(material, 'rollLength', 'матеріал')
      const roll = rollOf(m, 'rollLength')
      const w = num(width, 'rollLength', 'ширина')
      const h = num(height, 'rollLength', 'висота')
      const rows = rowsLength(num(m.width, 'rollLength', 'material.width'), roll, w, h, num(amount, 'rollLength', 'кількість'), ctx.rotate)
      if (rows === null) throw new CalcError(`rollLength: ${w} × ${h} мм не вміщається в рулон ${String(m.width)} мм`)
      return withWaste(rows, roll)
    },
    rollLengthMixed(material, places, amount) {
      const m = obj(material, 'rollLengthMixed', 'матеріал')
      const roll = rollOf(m, 'rollLengthMixed')
      if (!Array.isArray(places)) throw new CalcError('rollLengthMixed: places — має бути масивом')
      const qty = num(amount, 'rollLengthMixed', 'кількість')
      let rows = 0
      for (const p of places) {
        const pl = obj(p, 'rollLengthMixed', 'положення')
        const w = num(pl.width, 'rollLengthMixed', 'place.width')
        const h = num(pl.height, 'rollLengthMixed', 'place.height')
        const r = rowsLength(num(m.width, 'rollLengthMixed', 'material.width'), roll, w, h, qty, ctx.rotate)
        if (r === null) throw new CalcError(`rollLengthMixed: ${w} × ${h} мм не вміщається в рулон ${String(m.width)} мм`)
        rows += r
      }
      return places.length ? withWaste(rows, roll) : 0
    },
    getPrice(item, amount) {
      const it = obj(item, 'getPrice', 'позицію')
      const prices = meta(it).prices
      if (!prices) throw new CalcError(`getPrice: немає цін для «${String(it.name ?? 'позиції')}»`)
      return prices[tierIndex(num(amount, 'getPrice', 'кількість'))] ?? 0
    },
  }
}

/** names of the methods — reserved in the code */
export const METHOD_NAMES = ['itemsPerSheet', 'gridPerSheet', 'clicksPerSheet', 'contourLength', 'rollLength', 'rollLengthMixed', 'getPrice'] as const
