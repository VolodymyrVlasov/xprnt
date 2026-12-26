import { beforeAll, describe, expect, it } from 'vitest'

import { layoutCaption, productLayout } from '@/features/constructor/editor/layout'
import { parseNum, showNum } from '@/features/constructor/editor/panels/num'
import { defaultValues, runProduct } from '@/features/constructor/model/inputs'
import { optionRows } from '@/features/constructor/model/sources'
import { checkExample, validateProduct } from '@/features/constructor/model/validate'
import { indexSources } from '@/features/constructor/model/sources'
import { getParam } from '@/features/constructor/model/params'
import { enabledItems } from '@/features/constructor/model/sources'
import type { Product } from '@/features/constructor/types'

import { productTemplates, seedConstructorProducts } from '../data/products'

// db.ts persists to localStorage — an in-memory stand-in for the node test environment
const mem = new Map<string, string>()
globalThis.localStorage ??= {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
} as Storage

let store: typeof import('../products')

beforeAll(async () => {
  store = await import('../products')
})

const product = (key: Product['templateKey']): Product => {
  const t = productTemplates().find((x) => x.key === key)!
  return { id: 'new', name: 'Тест', categoryId: 'cat-sheet', templateKey: key, description: '', status: 'draft', imageId: null, icon: null, params: t.params, calculation: t.calculation, tech: t.tech, view: t.view, updatedAt: '', updatedBy: '' }
}

describe('control examples', () => {
  const withExample = (ix: ReturnType<typeof store.sourceIndex>, expected: (total: number) => number) => {
    const p = product('sheet')
    const values = { ...defaultValues(p, ix), quantity: 1000 }
    const first = checkExample(p, { id: 'e1', label: '', values, expected: null, prices: {} }, ix)
    const ex = { id: 'e1', label: '1000 шт', values, expected: expected(first.total!), prices: first.prices }
    return { ...p, calculation: { ...p.calculation, examples: [ex] } }
  }

  it('a match is ✓, another price blocks enabling', () => {
    const ix = store.sourceIndex()
    expect(checkExample(withExample(ix, (t) => t), withExample(ix, (t) => t).calculation.examples[0], ix).status).toBe('ok')
    const bad = withExample(ix, (t) => t + 5)
    expect(checkExample(bad, bad.calculation.examples[0], ix).status).toBe('mismatch')
    expect(validateProduct(bad, ix).errors.some((e) => e.text.includes('приклад'))).toBe(true)
  })

  it('changed nomenclature prices mark «ціни змінились» and do not block', () => {
    const ix = store.sourceIndex()
    const p = withExample(ix, (t) => t)
    const src = store.productSources()
    const dearer = indexSources({ ...src, items: src.items.map((i) => ({ ...i, prices: i.prices.map((x) => x * 1.3) })) })
    const r = checkExample(p, p.calculation.examples[0], dearer)
    expect(r.status).toBe('prices')
    expect(r.total).not.toBeCloseTo(p.calculation.examples[0].expected!, 2)
    expect(validateProduct(p, dearer).errors).toEqual([])
  })
})

describe('constructor mocks', () => {
  it('builds sources from nomenclature and equipment with unique item ids', () => {
    const src = store.productSources()
    expect(new Set(src.items.map((i) => i.id)).size).toBe(src.items.length)
    expect(src.items.every((i) => i.prices.length === 11)).toBe(true)
    expect(src.machines.find((m) => m.id === 'eq-dtf')?.options[0].minUnits).toBe(1)
  })

  it.each(['sheet', 'booklet', 'sticker', 'wide', 'tshirt', 'cup', 'canvas'] as const)('template %s calculates its default values', (key) => {
    const ix = store.sourceIndex()
    const p = product(key)
    const out = runProduct(p, defaultValues(p, ix), ix)
    expect(out.error).toBeNull()
    expect(out.total).toBeGreaterThan(0)
    expect(validateProduct(p, ix).errors).toEqual([])
  })

  it('enabled seed products pass validation', () => {
    const ix = store.sourceIndex()
    for (const p of seedConstructorProducts(new Date()).filter((x) => x.status === 'enabled')) expect(validateProduct(p, ix).errors, p.name).toEqual([])
  })

  it('the sheet scheme of a stapled booklet shows the spreads of the calculation', () => {
    const ix = store.sourceIndex()
    const p = product('booklet')
    const layout = productLayout(p, ix)
    const block = runProduct(p, defaultValues(p, ix), ix).result?.block as { perSheet: number }
    expect(layout.kind === 'sheet' && layout.count).toBe(block.perSheet)
    expect(layoutCaption(layout)).toContain('розворот')
  })

  it('wide-format cutting is priced per metre', () => {
    const ix = store.sourceIndex()
    const p = product('wide')
    expect(runProduct(p, defaultValues(p, ix), ix).rows.find((r) => r.field === 'cut')?.unit).toBe('м')
  })

  it('numbers in panel fields have a thousands separator and read back', () => {
    expect(showNum(10000)).toBe('10\u00a0000')
    expect(showNum(1234.5)).toBe('1\u00a0234,5')
    expect(parseNum(showNum(1234567.25))).toBe(1234567.25)
  })

  it('one row per option name over all materials', () => {
    const ix = store.sourceIndex()
    const p = product('sheet')
    const items = enabledItems(ix, getParam(p, 'material')!.groups)
    const rows = optionRows(ix, 'print', items, getParam(p, 'print')!)
    const names = rows.map((r) => r.name)
    expect(new Set(names).size).toBe(names.length)
    expect(names).toContain('CMYK 4+0')
    expect(rows.find((r) => r.name === 'CMYK 4+0')?.count).toBe(items.length)
  })

  it('reports products that offer a machine option', () => {
    const usage = store.productModeUsage()
    expect(usage.find((u) => u.equipmentId === 'eq-4065' && u.modeId === 'cmyk44')?.products).toContain('Листівки')
  })
})
