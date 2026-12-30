import { beforeAll, describe, expect, it, vi } from 'vitest'

import { defaultValues } from '@/features/constructor/model/inputs'
import { designPlaces, designScene, isDesignable } from '@/features/constructor/model/places'
import type { SourceIndex } from '@/features/constructor/model/sources'
import type { CalcValues } from '@/features/constructor/types'
import { type BlankScene, contourGap, freeSpot, type Sticker, squared, stickerShape } from '@/features/designer/model/blank'
import { sidesOf } from '@/features/designer/model/garment'
import { sideIssues, snapTo } from '@/features/designer/model/objects'
import { templateName, templatePdf } from '@/features/designer/model/templatePdf'
import type { ImageObject } from '@/features/designer/types'

import { seedSettings } from '../data/designs'
import { seedConstructorProducts } from '../data/products'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 })
let ix: SourceIndex
beforeAll(async () => {
  ix = (await import('../products')).sourceIndex()
})

const products = () => seedConstructorProducts(new Date())
const product = (key: string) => products().find((p) => p.templateKey === key)!
const values = (key: string, more: Partial<CalcValues> = {}): CalcValues => ({ ...defaultValues(product(key), ix), size: { preset: null, width: 70, height: 50, diameter: 0, radius: 0 }, ...more })

const blank = (p: Partial<BlankScene> = {}): BlankScene => ({ kind: 'sheet', sticker: true, width: 105, height: 148, round: false, radius: 0, bleedMm: 2, safeMm: 3, cut: 'pack', sides: 1, gapMm: 3, cutLayer: 'CutContour', ...p })
const geometry = (s: BlankScene) => sidesOf(s, []).get('sheetFront')!
const sticker = (id: string, x: number, y: number, p: Partial<ImageObject> = {}): ImageObject => ({ id, type: 'image', name: `${id}.png`, fileId: 'f', size: 1, url: '', pxW: 2000, pxH: 2000, keepRatio: false, cutUrl: null, halftone: null, x, y, w: 30, h: 30, rot: 0, cut: { shape: 'rect', radius: 3 }, ...p })
const kinds = (s: BlankScene, objects: ImageObject[]) => sideIssues('sheetFront', objects, geometry(s), seedSettings()).map((i) => [i.objectId, i.kind, i.blocking])

describe('a sheet or a sticker in the editor', () => {
  it.each(['sheet', 'sticker'])('«%s» takes its shape and size from the calculator', (key) => {
    const p = product(key)
    expect(isDesignable(p)).toBe(true)
    const scene = designScene(p, values(key), ix) as BlankScene
    expect(scene).toMatchObject({ kind: 'sheet', width: 70, height: 50, round: false, bleedMm: p.tech.bleedMm })
    // without a design a ready file is uploaded as before
    expect(designPlaces(p, values(key), ix)).toBeNull()
    const design = { id: 'd', scene, previews: {}, layouts: [] }
    const places = designPlaces(p, values(key, { design: design as unknown as CalcValues['design'] }), ix)!
    expect(places[0]).toEqual({ key: 'sheetFront', width: 70 + 2 * p.tech.bleedMm, height: 50 + 2 * p.tech.bleedMm })
  })
  it('several sets are uploaded as files', () => {
    expect(designScene(product('sheet'), values('sheet', { sets: 2 }), ix)).toBeNull()
  })
})

describe('stickers of a pack', () => {
  it('too close and too near the edge stop the design', () => {
    expect(kinds(blank(), [sticker('a', -30, 40), sticker('b', 2, 40)])).toEqual([['b', 'gap', true]])
    expect(kinds(blank(), [sticker('a', -38, 40)])).toEqual([['a', 'margin', true]])
    expect(kinds(blank(), [sticker('a', -30, 40), sticker('b', 10, 40)])).toEqual([])
  })
  it('circles are measured as circles', () => {
    const c = (x: number, y: number) => stickerShape(sticker('c', x, y, { cut: { shape: 'circle', radius: 0 } }) as Sticker)
    expect(contourGap(c(0, 0), c(30, 30))).toBeCloseTo(Math.hypot(30, 30) - 30)
  })
  it('a new sticker goes to a free place, a circle keeps one size', () => {
    const s = blank()
    const first = sticker('a', 0, 0, freeSpot(s, [], 30, 30))
    const second = sticker('b', 0, 0, freeSpot(s, [first], 30, 30))
    expect(kinds(s, [first, second])).toEqual([])
    expect(squared(sticker('c', 0, 0, { w: 30, h: 20, cut: { shape: 'circle', radius: 0 } }))).toMatchObject({ w: 20, h: 20 })
  })
})

describe('the bleed', () => {
  const s = blank({ cut: 'die', width: 70, height: 50 })
  it('a background that ends at the cut line is told about; «Заповнити» fixes it', () => {
    const short = sticker('a', 0, 25, { w: 70, h: 50, cut: null })
    expect(kinds(s, [short])).toEqual([['a', 'bleed', false]])
    const [full] = snapTo([short], 'cover', geometry(s))
    expect(kinds(s, [full as ImageObject])).toEqual([])
  })
})

describe('«Шаблон PDF»', () => {
  const read = (s: BlankScene) => new TextDecoder().decode(templatePdf(s))
  const name = (s: string) => `<FEFF${[...s].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('').toUpperCase()}>`

  it('a page of the size with the bleed, the lines on layers', () => {
    const out = read(blank({ cut: 'die', width: 70, height: 50 }))
    // 74 × 54 mm in points
    expect(out).toContain('/MediaBox [0 0 209.764 153.071]')
    for (const layer of ['Макет', 'Вильоти', 'Підкладка', 'CutContour', 'Безпечне поле']) expect(out).toContain(name(layer))
  })
  it('the table of objects points where they are', () => {
    const out = read(blank({ sides: 2, round: true, width: 50, height: 50, cut: 'kiss' }))
    const start = Number(out.match(/startxref\n(\d+)/)![1])
    expect(out.slice(start, start + 4)).toBe('xref')
    const offsets = [...out.matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]))
    offsets.forEach((o, i) => expect(out.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`))
    expect(out).toContain('/Count 2')
  })
  it('the name of the file says the size', () => {
    expect(templateName(blank({ cut: 'die', width: 70, height: 50 }))).toBe('shablon-nalipka-70x50.pdf')
    expect(templateName(blank({ round: true, width: 50, height: 50, sticker: false, cut: '' }))).toBe('shablon-d50.pdf')
  })
})
