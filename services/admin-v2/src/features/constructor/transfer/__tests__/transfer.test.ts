import { expect, it, vi } from 'vitest'


import type { Sources } from '../../types'
import { validateProduct } from '../../model/validate'
import { indexSources } from '../../model/sources'
import { buildFile, mergeMissing, parseFile, resolve } from '../model'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
const { seedConstructorProducts } = await import('@/mocks/data/products')
const { productSources } = await import('@/mocks/products')

const src = productSources()
const products = seedConstructorProducts(new Date('2026-12-30T12:00:00Z'))
const file = (name: string) => parseFile(JSON.stringify(buildFile(products.find((p) => p.name === name)!, src)))

/** the same nomenclature and equipment under other ids, as in another installation */
function elsewhere(s: Sources): Sources {
  const g = (id: string) => `x-${id}`
  const i = (id: number) => id + 100_000
  const finishing = <F extends Sources['groups'][number]['finishing']>(f: F) => ({
    print: f.print.map((b) => ({ ...b, equipmentId: g(b.equipmentId) })),
    cut: f.cut.map((b) => ({ ...b, equipmentId: g(b.equipmentId) })),
    coatings: f.coatings.map((c) => ({ ...c, groupId: g(c.groupId), variants: c.variants.map(i) })),
  })
  return {
    folders: s.folders,
    groups: s.groups.map((x) => ({ ...x, id: g(x.id), finishing: finishing(x.finishing) })),
    items: s.items.map((x) => ({ ...x, id: i(x.id), groupId: g(x.groupId), finishing: x.finishing && finishing(x.finishing) })),
    machines: s.machines.map((x) => ({ ...x, id: g(x.id) })),
  }
}

it('finds every reference of every sample product under other ids', () => {
  const to = elsewhere(src)
  const ix = indexSources(to)
  for (const p of products) {
    const r = resolve(file(p.name), to)
    expect(r.missing, p.name).toEqual([])
    const before = validateProduct(p, indexSources(src)).errors
    const after = validateProduct({ ...p, ...r.product }, ix).errors
    expect(after, p.name).toEqual(before)
  }
})

it('keeps a product as it is in its own installation', () => {
  for (const p of products) {
    const f = file(p.name)
    expect(resolve(f, src).product, p.name).toEqual(f.product)
  }
})

it('asks once for what is not there and takes the choice', () => {
  const empty: Sources = { folders: [], groups: [], items: [], machines: [] }
  const a = file('Листівки')
  const b = file('Візитки')
  const missing = mergeMissing([resolve(a, empty).missing, resolve(b, empty).missing])
  expect(missing.find((m) => m.label.endsWith('Mondi') || m.label.includes('Mondi'))?.files).toBe(2)
  expect(resolve(a, empty).product.params.find((p) => p.type === 'material')).toMatchObject({ groups: [], defaultItemId: null })

  const renamed: Sources = { ...src, groups: src.groups.map((g) => (g.id === 'g-mondi' ? { ...g, name: 'Інший папір' } : g)) }
  const asked = resolve(a, renamed).missing
  expect(asked.map((m) => m.kind)).toEqual(['group'])
  const r = resolve(a, renamed, { [asked[0].key]: 'g-mondi' })
  expect(r.lost).toBe(0)
  expect(r.product.params).toEqual(a.product.params)
})

it('refuses a foreign file', () => {
  expect(() => parseFile('{"a":1}')).toThrow('Це не файл калькулятора')
  expect(() => parseFile('x')).toThrow('Це не файл калькулятора')
})
