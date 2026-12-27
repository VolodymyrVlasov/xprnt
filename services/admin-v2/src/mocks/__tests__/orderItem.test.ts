/** A calculated product → a line of the order. */
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { designLayouts, expectedFiles, itemMaterials, itemParams, itemQty, mainMaterial } from '@/features/calculator/orderItem'
import { defaultPart, defaultValues, newWork } from '@/features/constructor/model/inputs'
import { newInsert } from '@/features/constructor/model/change'
import { getParam } from '@/features/constructor/model/params'
import { respond } from '@/features/constructor/model/plan'
import type { SourceIndex } from '@/features/constructor/model/sources'

import { seedConstructorProducts } from '../data/products'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 })

let ix: SourceIndex
beforeAll(async () => {
  ix = (await import('../products')).sourceIndex()
})
const named = (name: string) => seedConstructorProducts(new Date()).find((p) => p.name === name)!

describe('order line', () => {
  it('sticker pack: material, parameters and stock', () => {
    const p = named('Стікерпаки')
    const v = { ...defaultValues(p, ix), sets: 2 }
    const r = respond(p, v, ix, 'admin', () => 0)
    expect(mainMaterial(v, ix)).toBe('Паперова самоклейка UPM Raflatac SRA3+')
    expect(itemParams(p, v, ix)).toBe('105 × 148 мм · CMYK 4+0 · Стікерпак · 2 компл.')
    expect(itemQty(p, v, r)).toBe(200)
    expect(itemMaterials(r).map((m) => m.name)).toEqual(['Паперова самоклейка UPM Raflatac SRA3+'])
    expect(expectedFiles(p, v, ix)).toBe(2)
  })

  it('leaflet with a hole: the chosen place is in the text', () => {
    const p = named('Листівки')
    const g = getParam(p, 'post')!.groups.find((x) => x.groupId === 'g-drill')!
    const item = [...ix.items.values()].find((x) => x.name === 'Отвір 5 мм')!
    const v = { ...defaultValues(p, ix), post: [newWork(ix, g, item.id)] }
    expect(itemParams(p, v, ix)).toContain('Свердління отворів: отвір 5 мм (ліво центр)')
  })

  it('brochure: one file for the book and one per insert; the quantity is the print run', () => {
    const p = named('Брошури на пружині')
    const v0 = defaultValues(p, ix)
    const v = { ...v0, inserts: [newInsert(p, v0, defaultPart(getParam(p, 'block')!, ix))] }
    const r = respond(p, v, ix, 'admin', () => 0)
    expect(expectedFiles(p, v, ix)).toBe(2)
    expect(itemQty(p, v, r)).toBe(v.sets)
    expect(itemParams(p, v, ix)).toMatch(/обкладинка: .+ · блок: .+ стор\. · вставка: .+ після \d+/)
  })

  it('T-shirts: sizes and places in the text, one file per place, none without a print', () => {
    const p = named('Футболки DTF')
    const v = defaultValues(p, ix)
    expect(itemParams(p, v, ix)).toBe('DTF · Legacy · Біла · Унісекс: M 10 · перед 210 × 297 мм')
    expect(expectedFiles(p, v, ix)).toBe(1)
    expect(expectedFiles(p, { ...v, places: [] }, ix)).toBe(0)
  })

  it('a cup and a canvas: one layout from the editor; several sets are files without it', () => {
    for (const name of ['Чашки', 'Полотно на підрамнику']) {
      const p = named(name)
      const v = defaultValues(p, ix)
      expect(designLayouts(p, v, ix)).toEqual([undefined])
      expect(expectedFiles(p, v, ix)).toBe(1)
      if (v.sets) expect([designLayouts(p, { ...v, sets: 3 }, ix), expectedFiles(p, { ...v, sets: 3 }, ix)]).toEqual([null, 3])
    }
  })
})
