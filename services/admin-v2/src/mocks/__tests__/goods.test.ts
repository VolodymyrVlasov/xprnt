/** Cups, T-shirts and canvases of 27.12.2026 on the seed data. */
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { changeChoice, pickVariant, setSingleShirt, shirtsTotal, shortNames, siteValues, swatchesOf } from '@/features/constructor/model/goods'
import { defaultValues } from '@/features/constructor/model/inputs'
import { getParam } from '@/features/constructor/model/params'
import { respond } from '@/features/constructor/model/plan'
import { requirementLines as requirements } from '@/features/constructor/model/requirements'
import { type SourceIndex, variantItems } from '@/features/constructor/model/sources'
import type { CalcValues, Product } from '@/features/constructor/types'

import { seedConstructorProducts } from '../data/products'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 })

let ix: SourceIndex
beforeAll(async () => {
  ix = (await import('../products')).sourceIndex()
})
const products = seedConstructorProducts(new Date())
const of = (key: Product['templateKey']): Product => products.find((p) => p.templateKey === key)!
const calc = (p: Product, v: CalcValues, audience: 'admin' | 'site' = 'admin') => respond(p, v, ix, audience, () => 0)

describe('cups', () => {
  const p = of('cup')
  const cups = () => variantItems(ix, getParam(p, 'cup')!)
  const price = (group: string, color: string, quantity: number) => {
    const item = cups().find((i) => i.groupId === group && Object.values(i.attributes).includes(color))!
    return calc(p, { ...defaultValues(p, ix), cup: { groupId: group, itemId: item.id }, quantity }).perItem
  }

  it('10 blue cups of 310 ml: 220 ₴ each', () => {
    const r = calc(p, { ...defaultValues(p, ix), quantity: 10 })
    expect(r.issues).toEqual([])
    expect(r.total).toBe(2200)
  })

  it('the price list by volume, colour and quantity', () => {
    const steps = [1, 5, 10, 20, 50, 100]
    const row = (g: string, c: string) => steps.map((q) => price(g, c, q))
    expect(row('g-mugs180', 'Біла')).toEqual([250, 175, 165, 150, 140, 115])
    expect(row('g-mugs', 'Біла')).toEqual([250, 195, 180, 165, 155, 130])
    expect(row('g-mugs425', 'Біла')).toEqual([320, 270, 245, 225, 210, 175])
    expect(row('g-mugs180', 'Синя')).toEqual([260, 210, 195, 180, 165, 140])
    expect(row('g-mugs', 'Синя')).toEqual([300, 240, 220, 200, 190, 155])
    expect(row('g-mugs425', 'Синя')).toEqual([380, 325, 300, 275, 255, 215])
    expect(row('g-mugs', 'Хамелеон')).toEqual([350, 325, 300, 275, 255, 215])
  })

  it('every cup has its size and its colour circle', () => {
    expect(cups().every((i) => i.cup)).toBe(true)
    const colors = [...new Set(cups().map((i) => i.attributes['Колір']))]
    expect(swatchesOf(ix, getParam(p, 'cup')!, 'Колір', colors)).not.toBeNull()
  })

  it('volumes without the common word', () => {
    expect(shortNames(['Чашки 180 мл', 'Чашки 310 мл'])).toEqual(['180 мл', '310 мл'])
    expect(shortNames(['Чашки 180 мл'])).toEqual(['Чашки 180 мл'])
  })

  it('requirements name the print field and the safe zone', () => {
    const t = requirements(p, defaultValues(p, ix), ix).map((x) => `${x.title} ${x.text}`)
    expect(t).toContain('Файл: PDF або JPG, один макет на всю чашку.')
    expect(t).toContain('Розмір макета: 200 × 90 мм, без вильотів.')
  })
})

describe('T-shirts', () => {
  const p = of('tshirt')
  const prm = getParam(p, 'shirt')!
  const places = [
    { key: 'front' as const, width: 210, height: 260 },
    { key: 'sleeveLeft' as const, width: 80, height: 80 },
  ]

  it('the site starts from one shirt without a print', () => {
    const v = siteValues(p, defaultValues(p, ix), ix)
    expect(shirtsTotal(v)).toBe(1)
    expect(v.places).toEqual([])
    const r = calc(p, v, 'site')
    expect(r.issues).toEqual([])
    expect(r.total).toBe(180)
    expect(calc(p, { ...v, places }, 'site').total).toBeGreaterThan(180)
  })

  it('another colour keeps the quantities in the same sizes', () => {
    const v = defaultValues(p, ix)
    const [color] = prm.attributes.filter((a) => a.placement === 'choice').slice(-1)
    const all = variantItems(ix, prm)
    const other = all.find((i) => i.attributes[color.key] !== v.shirt!.choice[color.key])!.attributes[color.key]
    const next = changeChoice(ix, prm, v.shirt!, color.key, other)
    expect(next.choice[color.key]).toBe(other)
    expect(Object.values(next.cells)).toEqual(Object.values(v.shirt!.cells))
    expect(Object.keys(next.cells)).not.toEqual(Object.keys(v.shirt!.cells))
  })

  it('one characteristic changes, the others stay when there is such a shirt', () => {
    const all = variantItems(ix, prm)
    const order = prm.attributes.map((a) => a.key)
    const last = order[order.length - 1]
    const other = all.find((i) => order.slice(0, -1).every((k) => i.attributes[k] === all[0].attributes[k]) && i.attributes[last] !== all[0].attributes[last])!
    expect(pickVariant(all, order, all[0].attributes, last, other.attributes[last])).toBe(other)
    expect(shirtsTotal({ shirt: setSingleShirt(prm, other, 0) })).toBe(1)
  })

  it('an empty table and a print over the maximum give no price', () => {
    const v = defaultValues(p, ix)
    expect(calc(p, { ...v, shirt: { ...v.shirt!, cells: {} } }).issues.map((i) => i.field)).toContain('quantity')
    expect(calc(p, { ...v, places: [{ key: 'front', width: 320, height: 320 }] }).issues.map((i) => i.field)).toContain('places')
  })

  it('files by places', () => {
    const t = requirements(p, { ...defaultValues(p, ix), places }, ix).map((x) => `${x.title} ${x.text}`)
    expect(t[0]).toBe('Файли: 2 макети — перед і рукав лівий, кожен окремим файлом.')
    expect(t[1]).toBe('Розмір макета: дорівнює розміру друку: 210 × 260 мм і 80 × 80 мм, без вильотів.')
  })
})

describe('canvases', () => {
  const p = of('canvas')

  it('sets multiply the pictures; the plan is the layout the formula counts', () => {
    const v = defaultValues(p, ix)
    const one = calc(p, { ...v, quantity: 2, sets: 1 })
    const two = calc(p, { ...v, quantity: 2, sets: 2 })
    expect(one.issues).toEqual([])
    expect(two.result?.items).toBe(4)
    expect(two.roll?.items).toBe(4)
    expect(two.roll!.rows.reduce((a, r) => a + r.count * r.perRow, 0)).toBeGreaterThanOrEqual(4)
    expect(two.roll!.meters).toBeGreaterThan(one.roll!.meters)
  })

  it('without stretching there is no wrap', () => {
    const v = { ...defaultValues(p, ix), stretch: false }
    expect(calc(p, v).roll?.wrap).toBe(0)
    expect(requirements(p, v, ix).some((x) => x.title === 'Підворот:')).toBe(false)
  })
})
