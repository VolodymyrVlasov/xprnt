import { beforeAll, describe, expect, it } from 'vitest'

import { defaultValues, runProduct } from '@/features/constructor/model/inputs'
import { optionRows } from '@/features/constructor/model/sources'
import { validateProduct } from '@/features/constructor/model/validate'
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
  return { id: 'new', name: 'Тест', categoryId: 'cat-sheet', templateKey: key, description: '', status: 'draft', imageId: null, icon: null, params: t.params, calculation: t.calculation, tech: t.tech, updatedAt: '', updatedBy: '' }
}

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
