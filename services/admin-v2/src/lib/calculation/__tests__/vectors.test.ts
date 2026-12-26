/**
 * The 21 control cases of docs/admin-design/specs/16-cnst-vectors.json against the template codes.
 *
 * As the file's `note` says, the cases were produced with simplified methods: margin is one number for all four sides,
 * clicksPerSheet = print.sides, rollLength and rollLengthMixed without roll waste, one orientation per layout,
 * and flat prices (no tiers). Those simplified methods are injected here; the real ones are tested in methods.test.ts.
 */
import { describe, expect, it } from 'vitest'

import vectors from '../../../../../../docs/admin-design/specs/16-cnst-vectors.json'
import { isObj, type Value } from '../interpreter'
import { contour, itemsOnSheet, type Methods, placeGrid } from '../methods'
import type { PriceGroup, PriceMap, Priceable } from '../pricing'
import { calculate } from '../run'
import { TEMPLATE_CODE, type TemplateKey } from '../templates'

type Inputs = Record<string, Value>

const flat = (o: Value): Priceable | null => (isObj(o) && typeof o.unitPrice === 'number' ? { kind: 'item', label: String(o.name), unit: '', prices: Array(11).fill(o.unitPrice) } : null)

/** one row along the roll: the better of the two orientations, no gap, no waste */
function simpleRoll(rollWidth: number, w: number, h: number, amount: number): number {
  const len = (across: number, along: number) => {
    const perRow = Math.floor(rollWidth / across)
    return perRow > 0 ? Math.ceil(amount / perRow) * along : Infinity
  }
  return Math.min(len(w, h), len(h, w)) / 1000
}

const simplified: Methods = {
  itemsPerSheet: (w, h, m, gap, margin) => {
    const mat = m as Record<string, number>
    return itemsOnSheet(w as number, h as number, mat.width, mat.height, gap as number, margin as number, true)
  },
  gridPerSheet: (w, h, m, bleed, margin) => {
    const mat = m as Record<string, number>
    const g = placeGrid(w as number, h as number, mat.width, mat.height, bleed as number, margin as number, true)
    return { columns: g.cols, rows: g.rows, width: g.w, height: g.h }
  },
  clicksPerSheet: (print) => (print as Record<string, number>).sides,
  contourLength: (w, h, d, r) => contour(w as number, h as number, d as number, r as number),
  rollLength: (m, w, h, amount) => simpleRoll((m as Record<string, number>).width, w as number, h as number, amount as number),
  rollLengthMixed: (m, places, amount) =>
    (places as Record<string, number>[]).reduce((a, p) => a + simpleRoll((m as Record<string, number>).width, p.width, p.height, amount as number), 0),
  getPrice: (item) => (item as Record<string, number>).unitPrice,
}

const PART_FIELDS = ['material', 'print', 'coatingFront', 'coatingBack']
/** names the system prices — parameters and extra nomenclature of the cases */
const PRICED = ['material', 'print', 'cut', 'coatingFront', 'coatingBack', 'binding', 'cup', 'film', 'press', 'minCut', 'frame', 'fixing']

function priceMap(inputs: Inputs): PriceMap {
  const map: PriceMap = {}
  for (const k of PRICED) if (k in inputs || ['frame', 'fixing'].includes(k)) map[k] = flat(inputs[k])
  for (const k of ['post', 'custom', 'shirts']) {
    const arr = inputs[k]
    if (Array.isArray(arr)) map[k] = { kind: 'list', list: arr.map((x) => flat(x)!), sharedTier: k === 'shirts' }
  }
  const group = (p: Inputs): PriceGroup => ({ kind: 'group', fields: Object.fromEntries(PART_FIELDS.map((f) => [f, flat(p[f] ?? null)])) })
  for (const part of ['cover', 'block']) {
    const p = inputs[part]
    if (isObj(p)) map[part] = group(p as Inputs)
    else if (part in inputs) map[part] = null
  }
  if (Array.isArray(inputs.inserts)) map.inserts = { kind: 'groups', list: inputs.inserts.map((x) => group(x as Inputs)) }
  return map
}

/** each part exposes all its fields to the code (coatingFront / coatingBack may be null) */
function normalize(inputs: Inputs): Inputs {
  const out: Inputs = { ...inputs }
  const full = (p: Value): Value => ({ coatingFront: null, coatingBack: null, ...(p as Inputs) })
  for (const part of ['cover', 'block']) if (isObj(out[part])) out[part] = full(out[part])
  if (Array.isArray(out.inserts)) out.inserts = out.inserts.map(full)
  if (!('quantity' in out)) out.quantity = 0
  // canvas without stretch: the case omits fixing and frame; in a product they are parameters, null when not selected
  if ('stretch' in out) {
    out.fixing = out.fixing ?? null
    out.frame = out.frame ?? null
  }
  return out
}

function expectClose(actual: unknown, expected: unknown, path: string) {
  if (typeof expected === 'number') {
    expect(typeof actual, path).toBe('number')
    expect(Math.abs((actual as number) - expected), `${path}: ${String(actual)} ≠ ${expected}`).toBeLessThanOrEqual(0.001)
  } else if (Array.isArray(expected)) {
    expect(Array.isArray(actual), path).toBe(true)
    expect((actual as unknown[]).length, `${path}.length`).toBe(expected.length)
    expected.forEach((x, i) => expectClose((actual as unknown[])[i], x, `${path}[${i}]`))
  } else if (expected && typeof expected === 'object') {
    for (const [k, v] of Object.entries(expected)) expectClose((actual as Record<string, unknown>)[k], v, `${path}.${k}`)
    expect(Object.keys(actual as object).sort(), `${path} keys`).toEqual(Object.keys(expected).sort())
  } else expect(actual, path).toEqual(expected)
}

describe('16-cnst-vectors.json', () => {
  it('has 21 cases', () => {
    expect(vectors.cases).toHaveLength(21)
  })

  vectors.cases.forEach((c, i) => {
    it(`case ${i + 1}: ${c.template}`, () => {
      const inputs = normalize(c.inputs as Inputs)
      const out = calculate({ code: TEMPLATE_CODE[c.template as TemplateKey], inputs, methods: simplified, prices: priceMap(inputs), divisor: 1 })
      expect(out.error, out.error?.message).toBeNull()
      expectClose(out.result, c.expected, 'result')
      // flat prices, costs rounded to kopecks per row
      expect(Math.abs(out.total - c.flatTotal), `total ${out.total} ≠ ${c.flatTotal}`).toBeLessThanOrEqual(0.011)
    })
  })
})
