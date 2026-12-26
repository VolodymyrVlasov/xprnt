/** The calculators of 26.12.2026 on the seed data: the real sticker pack order, kiss-cut grid, die-cut, brochures, holes. */
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { newInsert, pagesRule, setBinding } from '@/features/constructor/model/change'
import { defaultPart, defaultValues, newWork, runProduct } from '@/features/constructor/model/inputs'
import { getParam } from '@/features/constructor/model/params'
import { respond } from '@/features/constructor/model/plan'
import type { SourceIndex } from '@/features/constructor/model/sources'
import type { CalcValues, Product } from '@/features/constructor/types'

import { seedConstructorProducts } from '../data/products'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 })

let ix: SourceIndex
beforeAll(async () => {
  ix = (await import('../products')).sourceIndex()
})

const products = seedConstructorProducts(new Date())
const named = (name: string): Product => products.find((p) => p.name === name)!
const calc = (p: Product, v: CalcValues = {}, audience: 'admin' | 'site' = 'admin') => respond(p, { ...defaultValues(p, ix), ...v }, ix, audience, () => 0)
const qty = (r: ReturnType<typeof calc>, field: string) => r.rows.find((x) => x.field === field)?.qty

describe('stickers', () => {
  it('the real order: sticker pack A6, 100 pcs → 13 sheets, 146 m, 833 ₴', () => {
    const r = calc(named('Стікерпаки'))
    expect(r.issues).toEqual([])
    expect(r.sheets[0]).toMatchObject({ cols: 2, rows: 4, perSheet: 8, sheets: 13 })
    expect(qty(r, 'cut')).toBe(146)
    expect(r.total).toBe(833)
    expect(r.perItem).toBe(8.33)
    expect(r.quantity).toBe(100)
  })

  it('rectangular kiss-cut: a grid with shared cut lines, whole sheets', () => {
    const p = named('Стікери прямокутні')
    const r = calc(p, { coatingFrontId: 3320, coatingBackId: 3320 })
    expect(r.sheets[0]).toMatchObject({ grid: true, cols: 6, rows: 6, perSheet: 36, sheets: 16 })
    expect(r.quantity).toBe(504)
    expect(qty(r, 'cut')).toBe(71)
    expect(r.perItem).toBe(Math.round((r.total! / 504) * 100) / 100)
  })

  it('die-cut: two contours, the requested quantity', () => {
    const r = calc(named('Стікери прямокутні'), { cutKey: 'Die-cut' })
    expect(r.sheets[0]).toMatchObject({ grid: false, backing: 1, cols: 4, rows: 7, perSheet: 28 })
    expect(r.quantity).toBe(500)
    // (240 + 248) mm × 28 × 18 full sheets
    expect(qty(r, 'cut')).toBe(246)
  })

  it('round kiss-cut is a multiple of the sheet, rounded corners do not share lines', () => {
    const round = calc(named('Наліпки круглі'))
    expect(round.sheets[0]).toMatchObject({ shape: 'round', perSheet: 35 })
    expect(round.quantity).toBe(1015)
    expect(calc(named('Стікери заокруглені')).sheets[0]).toMatchObject({ shape: 'rounded', grid: false, perSheet: 28 })
  })

  it('a radius over half of the shorter side gives no price', () => {
    const r = calc(named('Стікери заокруглені'), { size: { preset: null, width: 70, height: 50, diameter: 0, radius: 26 } })
    expect(r.total).toBeNull()
    expect(r.issues[0].field).toBe('radius')
  })
})

describe('leaflets', () => {
  it('makeready only with two-sided print, coating or post-press', () => {
    const p = named('Листівки')
    expect(calc(p, { quantity: 40 }).sheets[0]).toMatchObject({ perSheet: 8, sheets: 7 })
    expect(calc(p, { quantity: 40, printKey: 'CMYK 4+0' }).sheets[0].sheets).toBe(5)
  })

  it('an own sheet changes the layout; a sheet outside the machine gives no price', () => {
    const p = named('Листівки')
    const r = calc(p, { quantity: 40, materialId: 3310, sheet: { widthMm: 297, heightMm: 420 } })
    expect(r.sheets[0]).toMatchObject({ sheetW: 297, sheetH: 420, cols: 2, rows: 2, perSheet: 4, sheets: 12 })
    expect(r.rows.find((x) => x.field === 'material')?.cost).toBe(0)
    expect(calc(p, { sheet: { widthMm: 700, heightMm: 1000 } }).issues[0]).toMatchObject({ field: 'sheet' })
  })

  it('two holes: own places, one shared price tier', () => {
    const p = named('Листівки')
    const g = getParam(p, 'post')!.groups.find((x) => x.groupId === 'g-drill')!
    const id = ix.byGroup.get('g-drill')![0].id
    const first = newWork(ix, g, id)
    const second = newWork(ix, g, id, [first])
    expect(first.options).toEqual([{ optionId: 'op-place', paramId: 'l' }])
    expect(second.options[0].paramId).not.toBe('l')
    const r = calc(p, { quantity: 30, post: [first, second] })
    expect(r.rows.filter((x) => x.field.startsWith('post')).map((x) => [x.qty, x.tier])).toEqual([[30, 50], [30, 50]])
  })

  it('the site gets no parts of the price', () => {
    const r = calc(named('Листівки'), {}, 'site')
    expect(r.total).toBeGreaterThan(0)
    expect(r.rows).toEqual([])
    expect(r.result).toBeNull()
  })
})

describe('brochures', () => {
  it('staple: spreads; spring: leaves', () => {
    const staple = calc(named('Буклети А4 → А5'))
    expect(staple.sheets.map((s) => [s.title, s.perSheet, s.sheets, s.fold])).toEqual([['Обкладинка', 2, 27, 'v'], ['Блок', 2, 202, 'v']])
    const spring = calc(named('Брошури на пружині'))
    expect(spring.sheets.map((s) => [s.title, s.perSheet, s.sheets, s.fold])).toEqual([['Обкладинка', 4, 27, null], ['Блок', 4, 302, null]])
  })

  it('several inserts are priced one by one', () => {
    const p = named('Брошури на пружині')
    const v = defaultValues(p, ix)
    const one = newInsert(p, v, defaultPart(getParam(p, 'insert')!, ix))
    expect(one).toMatchObject({ pages: 4, afterPage: 24 })
    const r = calc(p, { inserts: [one, one] })
    expect(r.sheets.map((s) => s.title)).toEqual(['Обкладинка', 'Блок', 'Вставка 1', 'Вставка 2'])
    expect(r.rows.filter((x) => /^inserts\[\d\]\.material$/.test(x.field))).toHaveLength(2)
    expect(r.total).toBeGreaterThan(calc(p).total!)
  })

  it('another binding moves the pages to the nearest allowed number', () => {
    const p = named('Брошури на пружині')
    const v = setBinding(p, { ...defaultValues(p, ix), parts: { ...defaultValues(p, ix).parts, block: { ...defaultValues(p, ix).parts!.block!, pages: 46 } } }, 3080)
    expect(v.parts?.block?.pages).toBe(48)
    expect(pagesRule(p, getParam(p, 'binding')!.items[0])).toEqual({ min: 8, max: 64, multiple: 4 })
    expect(calc(p, { parts: { ...v.parts, block: { ...v.parts!.block!, pages: 47 } } }).issues[0].field).toBe('pages')
  })
})

it('every seed product calculates its default values', () => {
  for (const p of products) expect(runProduct(p, defaultValues(p, ix), ix).error, p.name).toBeNull()
})
