/**
 * Pricing of a calculation result — done by the system, not by the code (specs/16-cnst-formulas.md, «Дві задачі»).
 *
 * For every field of `result` whose name is a parameter or an extra-nomenclature name and whose value > 0:
 * tier by the quantity in the item's own unit → unit price on that tier → cost = quantity × price → sum.
 * Arrays (post, custom, shirts) match the selected items by index; cover / block are nested, inserts — a list of them.
 * Rows of one list may share one tier by the sum of the list (shirts of one size table); the same item in several
 * rows of a list (two holes) shares the tier of its own sum.
 * Quantities below 1 use the first tier. Other fields are informational, without a price.
 */
import { TIERS, tierIndex } from '@/features/equipment/pricing'

import { CalcError, isObj, type Value } from './interpreter'

export interface Priceable {
  kind: 'item'
  /** item or option name (the second line of the «Результат» row) */
  label: string
  unit: string
  /** 11 tier prices */
  prices: number[]
  /** the same item in several rows of a list has the same key */
  key?: string
  /** the operation of the workshop behind the price: a machine option or a nomenclature group (features/production) */
  op?: string
}

export interface PriceList {
  kind: 'list'
  list: Priceable[]
  /** all rows share one tier, by the sum of the list (shirts) */
  sharedTier?: boolean
}

export interface PriceGroup {
  kind: 'group'
  fields: PriceMap
}

/** a list of nested parts (inserts), matched by index */
export interface PriceGroups {
  kind: 'groups'
  list: PriceGroup[]
}

/**
 * Field name → what prices it. `null` — the name is a parameter, but nothing is selected (a quantity > 0 is an error).
 * A name that is not in the map is informational.
 */
export type PriceMap = { [field: string]: Priceable | PriceList | PriceGroup | PriceGroups | null }

export interface ResultRow {
  /** «material», «post[0]», «cover.print» */
  field: string
  label: string | null
  /** numeric value; informational arrays / objects — `value` */
  qty: number | null
  value: unknown
  unit: string | null
  /** threshold of the tier (TIERS[i]) */
  tier: number | null
  price: number | null
  cost: number | null
  priced: boolean
  /** the operation of the workshop, see Priceable.op */
  op?: string
  /** nomenclature item, for its drying time */
  itemId?: number
}

const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100
const clean = (x: number) => Math.round(x * 1e9) / 1e9

/** every number of the result must be finite and not negative */
export function checkNumbers(result: Record<string, Value>, fieldLines: Record<string, number>): void {
  const walk = (v: Value, path: string, line: number) => {
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw new CalcError(`Нечислове значення ${path}: ${String(v)}`, line)
      if (v < 0) throw new CalcError(`Відʼємне значення ${path}: ${clean(v)}`, line)
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`, line))
    else if (isObj(v)) for (const k of Object.keys(v)) walk(v[k], `${path}.${k}`, line)
  }
  for (const k of Object.keys(result)) walk(result[k], `result.${k}`, fieldLines[k] ?? 1)
}

function itemRow(field: string, qty: number, p: Priceable, tierQty = qty): ResultRow {
  if (qty <= 0) return { field, label: p.label, qty: 0, value: 0, unit: p.unit, tier: null, price: null, cost: null, priced: false }
  const i = tierIndex(tierQty)
  const price = p.prices[i] ?? 0
  return { field, label: p.label, qty: clean(qty), value: clean(qty), unit: p.unit, tier: TIERS[i], price, cost: round2(qty * price), priced: true, ...(p.op ? { op: p.op } : {}), ...(p.key ? { itemId: Number(p.key) } : {}) }
}

const infoRow = (field: string, v: Value): ResultRow => ({
  field,
  label: null,
  qty: typeof v === 'number' ? clean(v) : null,
  value: typeof v === 'number' ? clean(v) : v,
  unit: null,
  tier: null,
  price: null,
  cost: null,
  priced: false,
})

const notNumber = (path: string, line: number) => new CalcError(`${path} — має бути числом`, line)
const notSelected = (path: string, line: number) => new CalcError(`Кількість для параметра, який не вибрано: ${path}`, line)

function priceFields(result: Record<string, Value>, map: PriceMap, fieldLines: Record<string, number>, prefix: string, rows: ResultRow[], line?: number) {
  for (const key of Object.keys(result)) {
    const v = result[key]
    const field = prefix + key
    const ln = line ?? fieldLines[key] ?? 1
    if (!(key in map)) {
      rows.push(infoRow(field, v))
      continue
    }
    const p = map[key]
    if (p === null) {
      // a parameter that is not selected: only zeros / empty values are allowed
      const positive = (x: Value): boolean => (typeof x === 'number' ? x > 0 : Array.isArray(x) ? x.some(positive) : isObj(x) ? Object.values(x).some(positive) : false)
      if (positive(v)) throw notSelected(`result.${field}`, ln)
      rows.push(infoRow(field, v))
      continue
    }
    if (p.kind === 'item') {
      if (typeof v !== 'number') throw notNumber(`result.${field}`, ln)
      rows.push(itemRow(field, v, p))
    } else if (p.kind === 'list') {
      if (!Array.isArray(v)) throw new CalcError(`result.${field} — має бути масивом`, ln)
      if (!v.length) {
        rows.push(infoRow(field, v))
        continue
      }
      v.forEach((x, i) => {
        if (typeof x !== 'number') throw notNumber(`result.${field}[${i}]`, ln)
      })
      const nums = v as number[]
      const sum = nums.reduce((a, x) => a + x, 0)
      nums.forEach((x, i) => {
        const item = p.list[i]
        if (!item) {
          if (x > 0) throw notSelected(`result.${field}[${i}]`, ln)
          rows.push(infoRow(`${field}[${i}]`, x))
          return
        }
        const same = item.key === undefined ? x : nums.reduce((a, y, k) => (p.list[k]?.key === item.key ? a + y : a), 0)
        rows.push(itemRow(`${field}[${i}]`, x, item, p.sharedTier ? sum : same))
      })
    } else if (p.kind === 'groups') {
      if (!Array.isArray(v)) throw new CalcError(`result.${field} — має бути масивом`, ln)
      v.forEach((x, i) => {
        if (!isObj(x)) throw new CalcError(`result.${field}[${i}] — має бути обʼєктом`, ln)
        const g = p.list[i]
        if (!g) throw notSelected(`result.${field}[${i}]`, ln)
        priceFields(x, g.fields, fieldLines, `${field}[${i}].`, rows, ln)
      })
    } else {
      if (!isObj(v)) throw new CalcError(`result.${field} — має бути обʼєктом`, ln)
      priceFields(v, p.fields, fieldLines, `${field}.`, rows, ln)
    }
  }
}

export function priceResult(result: Record<string, Value>, map: PriceMap, fieldLines: Record<string, number>): { rows: ResultRow[]; total: number } {
  const rows: ResultRow[] = []
  priceFields(result, map, fieldLines, '', rows)
  const total = round2(rows.reduce((a, r) => a + (r.cost ?? 0), 0))
  return { rows, total }
}
