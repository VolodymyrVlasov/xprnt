/** Templates of the server = the templates of the prototype without its sample nomenclature. WRITE=1 renews the file. */
import { readFileSync, writeFileSync } from 'node:fs'

import { expect, it } from 'vitest'

import { CATEGORIES } from '@/mocks/data/catalog'
import { productTemplates } from '@/mocks/data/products'

import type { ProductTemplate } from './types'

const FILE = '../order-service/src/product_templates.json'

/** groups, positions and machines every installation has its own */
const LISTS = new Set(['groups', 'frames'])
const CHOSEN = new Set(['defaultItemId', 'defaultFrameId', 'defaultOptionKey', 'pressId', 'itemId'])
function clean(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(clean)
  if (!x || typeof x !== 'object') return x
  return Object.fromEntries(
    Object.entries(x).map(([k, v]) => {
      if (LISTS.has(k) || (k === 'items' && (x as { type?: string }).type !== 'places') || k === 'disabledOptionKeys') return [k, []]
      return [k, CHOSEN.has(k) ? null : clean(v)]
    }),
  )
}
function forServer(t: ProductTemplate): ProductTemplate {
  const params = clean(t.params) as ProductTemplate['params']
  for (const p of params) if (p.type === 'shirt' || p.type === 'cup') p.attributes = p.attributes.map((a) => ({ ...a, default: null }))
  return { ...t, params, calculation: { ...t.calculation, extras: clean(t.calculation.extras) as ProductTemplate['calculation']['extras'] } }
}

it('the server has the same templates', () => {
  const want = { categories: CATEGORIES, templates: productTemplates().map(forServer) }
  if (process.env.WRITE) writeFileSync(FILE, `${JSON.stringify(want, null, 1)}\n`)
  expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(want)
})
