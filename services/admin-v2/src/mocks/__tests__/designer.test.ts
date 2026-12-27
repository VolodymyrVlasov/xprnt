import { beforeAll, describe, expect, it, vi } from 'vitest'

import type { SourceIndex } from '@/features/constructor/model/sources'
import type { DesignScene } from '@/features/constructor/types'
import { sidesOf } from '@/features/designer/model/garment'
import { halftoneDots } from '@/features/designer/model/halftone'
import { historyReducer, type History } from '@/features/designer/model/history'
import { activeSnap, allPrints, boundsOf, bringInside, dpiOf, dropEmpty, fitSide, type Geometry, offsets, placeImage, putFile, resizeObject, shrinkToDpi, shrinkToLimit, sideBounds, sideIssues, snapTo, toPlaces } from '@/features/designer/model/objects'
import { framesOf, layoutOk, layoutReady, layoutsOf } from '@/features/designer/model/layouts'
import { layoutText, type Measure, retext, smallestCircle } from '@/features/designer/model/text'
import type { DesignSides, FrameObject, ImageObject, TextObject } from '@/features/designer/types'

import { designScene, printLimit } from '@/features/constructor/model/places'
import { defaultValues } from '@/features/constructor/model/inputs'

import { cutBackground } from '../cutBackground'
import { nameLayouts } from '../layoutNames'
import { seedSettings } from '../data/designs'
import { seedGarments } from '../data/garments'
import { seedConstructorProducts } from '../data/products'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 })
let sourceIndex: () => SourceIndex
beforeAll(async () => {
  ;({ sourceIndex } = await import('../products'))
})

const LIMIT = { short: 300, long: 490 }
const shirt = (p: Partial<Extract<DesignScene, { kind: 'shirt' }>> = {}): DesignScene => ({ kind: 'shirt', fill: '#ffffff', item: null, size: 'M', sizes: ['M'], keys: ['front', 'back', 'sleeveLeft', 'sleeveRight'], seamGapMm: 10, limit: LIMIT, ...p })
/** no template for this shirt: the outline of the boards, 520 × 720 mm */
const G = sidesOf(shirt(), seedGarments(new Date()))
const front = { ...G.get('front')!, measured: true }
const sleeve = G.get('sleeveLeft')!
const geometry: Geometry = new Map([...G, ['front', front]])
const cup = sidesOf({ kind: 'cup', heightMm: 96, diameterMm: 82, printWidthMm: 200, printHeightMm: 90, inside: '#1c2a7a', handle: '#1c2a7a' }, []).get('wrap')!
const canvas = sidesOf({ kind: 'canvas', width: 400, height: 600, wrapMm: 40, safeMm: 10 }, []).get('face')!
const s = seedSettings()
const placesOf = (sides: DesignSides, g = geometry) => toPlaces(allPrints(sides, g, s.joinMm))
const image = (p: Partial<ImageObject> = {}): ImageObject => ({ id: 'i', type: 'image', name: 'a.png', fileId: 'f', size: 1, url: '', pxW: 2700, pxH: 2443, keepRatio: true, cutUrl: null, halftone: null, x: 0, y: 155, w: 210, h: 190, rot: 0, ...p })
const frame = (p: Partial<FrameObject> = {}): FrameObject => ({ id: 'r', type: 'frame', file: null, x: 0, y: 208.5, w: 210, h: 297, rot: 0, ...p })
/** every letter is 100 wide and 140 high in a font of 200 */
const measure: Measure = (line, _f, em) => ({ left: 0, right: (line.length * em) / 2, ascent: em * 0.7, descent: 0, advance: (line.length * em) / 2 })
const text = (p: Partial<TextObject> = {}): TextObject => ({ id: 't', type: 'text', text: 'АБ', fontId: 'inter', capMm: 70, align: 'left', color: '#000000', x: 0, y: 100, w: 100, h: 70, rot: 0, ...p })

describe('prints of the board Pd-Shirt', () => {
  const caption = text({ w: 186, h: 53, y: 293.5 })
  const sides = { front: [image(), caption], sleeveLeft: [image({ w: 80, h: 80, y: 50 })], back: [] }

  it('one side with something on it is one print with a common frame', () => {
    expect(placesOf(sides)).toEqual([
      { key: 'front', width: 210, height: 260, top: 60, dx: 0 },
      { key: 'sleeveLeft', width: 80, height: 80, top: 10, dx: 0 },
    ])
  })
  it('distances to the edges of a size M', () => {
    expect(offsets(sideBounds(sides.front)!, front)).toEqual({ top: 60, bottom: 297, left: 155, right: 155 })
    expect(offsets(sideBounds(sides.sleeveLeft)!, sleeve)).toMatchObject({ bottom: expect.closeTo(140), left: 75, right: 75 })
  })
  it('327 dpi is good, a larger print is not', () => {
    expect(dpiOf(image())).toBe(327)
    expect(sideIssues('front', [image()], front, s)).toEqual([])
    expect(sideIssues('front', [image({ w: 300, h: 271, y: 170 })], front, s)).toMatchObject([{ kind: 'dpi', blocking: false }])
  })
  it('an object outside the zone blocks the order', () => {
    expect(sideIssues('front', [image({ x: 160 })], front, s)).toMatchObject([{ kind: 'outside', blocking: true }])
  })
})

describe('settings of the product', () => {
  it('black letters on a black shirt give a warning', () => {
    expect(sideIssues('front', [text()], { ...front, fill: '#1c1c1e' }, s, undefined, measure)).toMatchObject([{ kind: 'contrast', blocking: false }])
    expect(sideIssues('front', [text()], front, s, undefined, measure)).toEqual([])
  })
  it('a shirt without a template has no measured edges, a sleeve always has', () => {
    expect(G.get('front')!.measured).toBe(false)
    expect(sleeve.measured).toBe(true)
  })
  it('the back is counted from its own collar', () => {
    expect(G.get('back')).toMatchObject({ originY: 41, bottomMm: 679, widthMm: 520 })
  })
})

describe('several prints on one side', () => {
  const logo = image({ id: 'a', w: 100, h: 90, x: 110, y: 100 })
  it('objects far apart are printed separately, near ones together', () => {
    expect(placesOf({ front: [logo, image({ id: 'b', w: 200, h: 180, y: 350 })] }).map((p) => [p.key, p.part, p.width])).toEqual([['front', undefined, 100], ['front', 2, 200]])
    expect(placesOf({ front: [logo, image({ id: 'b', w: 100, h: 90, x: 110, y: 200 })] })).toHaveLength(1)
  })
  it('layouts of the manager never merge', () => {
    expect(placesOf({ front: [frame({ id: 'a', w: 100, h: 100, y: 100 }), frame({ id: 'b', w: 100, h: 100, y: 205 })] })).toHaveLength(2)
  })
  it('one print is limited by the machines, either way round', () => {
    const wide = image({ w: 420, h: 280, y: 200 })
    expect(sideIssues('front', [wide], front, s)).toEqual(expect.not.arrayContaining([expect.objectContaining({ kind: 'tooBig' })]))
    const big = image({ w: 380, h: 344, y: 230 })
    expect(sideIssues('front', [big], front, s)).toContainEqual(expect.objectContaining({ kind: 'tooBig', blocking: true, limit: LIMIT }))
    const [small] = shrinkToLimit([big], 'i', front, s.joinMm)
    expect(small.h).toBeCloseTo(300)
    expect(small.y).toBeCloseTo(230)
  })
  it('the limit of an order: the roll or the table and the heat press', () => {
    const p = seedConstructorProducts(new Date()).find((x) => x.name === 'Футболки DTF')!
    const ix = sourceIndex()
    const v = defaultValues(p, ix)
    expect(printLimit(p, { ...v, printKey: 'DTF' }, ix)).toEqual({ short: 300, long: 490 })
    expect(printLimit(p, { ...v, printKey: 'DTG' }, ix)).toEqual({ short: 380, long: 480 })
  })
  it('the smaller sizes of the order need the print inside too', () => {
    const p = seedConstructorProducts(new Date()).find((x) => x.name === 'Футболки DTF')!
    const ix = sourceIndex()
    const all = designScene(p, defaultValues(p, ix), ix)
    if (all?.kind !== 'shirt') throw new Error('no shirt')
    const g = sidesOf({ ...all, sizes: ['XS', 'M'] }, seedGarments(new Date())).get('front')!
    expect(g.others.map((o) => o.size)).toEqual(['XS'])
    const at = g.zone.y + g.zone.h - 60
    expect(sideIssues('front', [image({ w: 100, h: 90, y: at })], g, s)).toMatchObject([{ kind: 'size', sizes: ['XS'], blocking: true }])
  })
})

describe('cups and canvases', () => {
  it('a sheet is always printed as a whole', () => {
    expect(placesOf({ wrap: [image({ w: 40, h: 40, y: 40 }), image({ id: 'b', w: 40, h: 40, x: 70, y: 40 })] }, new Map([['wrap', cup]]))).toMatchObject([{ key: 'wrap', width: 200, height: 90 }])
    expect(placesOf({ face: [image()] }, new Map([['face', canvas]]))).toMatchObject([{ key: 'face', width: 480, height: 680 }])
  })
  it('a layout fills a canvas; on a cup only one made for the cup does', () => {
    const file = (pxW: number, pxH: number) => ({ id: 'f', name: 'a.png', size: 1, url: 'u', pxW, pxH, wMm: null, hMm: null, preflight: null })
    expect(boundsOf(putFile(null, file(1000, 1000), canvas, 300)).w).toBeCloseTo(680)
    expect(boundsOf(putFile(null, file(2000, 900), cup, 300)).w).toBeCloseTo(200)
    expect(boundsOf(putFile(null, file(1000, 1000), cup, 300)).h).toBeCloseTo(90)
  })
  it('white edges: the face blocks nothing, the folds may be mirrored', () => {
    const face = image({ w: 400, h: 600, y: 300, pxW: 6000, pxH: 9000 })
    expect(sideIssues('face', [face], canvas, s)).toMatchObject([{ kind: 'folds', blocking: false }])
    expect(sideIssues('face', [face], canvas, s, { mode: 'mirror' })).toEqual([])
    expect(sideIssues('face', [{ ...face, w: 200, h: 300 }], canvas, s, { mode: 'mirror' })).toMatchObject([{ kind: 'face' }])
  })
  it('a text that left the field comes back, a larger one also becomes smaller', () => {
    expect(boundsOf(bringInside(text({ w: 100, h: 20, x: 90, y: 40 }), cup))).toMatchObject({ x: 0, w: 100 })
    expect(boundsOf(bringInside(text({ w: 400, h: 20, y: 40 }), cup))).toMatchObject({ x: -100, w: 200 })
  })
})

describe('editing', () => {
  it('a rotated object takes the frame around it', () => {
    const b = boundsOf(image({ rot: 90 }))
    expect(b.w).toBeCloseTo(190)
    expect(b.h).toBeCloseTo(210)
  })
  it('a new width keeps the proportions and the top edge', () => {
    const o = resizeObject(image(), { w: 105 })
    expect([o.w, o.h, boundsOf(o).y]).toEqual([105, 95, 60])
    expect(resizeObject(image({ keepRatio: false }), { w: 105 }).h).toBe(190)
  })
  it('letters grow with the frame of the text', () => {
    expect(resizeObject(text(), { w: 200 }).capMm).toBe(140)
  })
  it('quick positions', () => {
    const chest = snapTo([image()], 'chestLeft', front)
    expect(sideBounds(chest)!.w).toBeCloseTo(100)
    expect(sideBounds(chest)!.y).toBeCloseTo(50)
    expect(sideBounds(chest)!.x).toBeGreaterThan(0)
    expect(activeSnap(chest, front)).toBe('chestLeft')
    // the short side is the width of the film
    expect(sideBounds(snapTo([image({ x: 40 })], 'full', front))!.h).toBeCloseTo(300)
    expect(activeSnap([image()], front)).toBe('center')
    expect(sideBounds(snapTo([image({ w: 60, h: 60 })], 'low', sleeve))).toMatchObject({ x: -30, y: 151 })
  })
  it('the manager resizes a rectangle freely and a ready design in proportion', () => {
    expect(fitSide([frame()], { w: 148 })[0]).toMatchObject({ w: 148, h: 297, x: 0, y: 208.5 })
    const both = fitSide([image(), text({ w: 210, h: 70, y: 285 })], { w: 105 })
    expect(sideBounds(both)).toMatchObject({ x: -52.5, y: 60, w: 105, h: 130 })
  })
  it('a new image is 300 dpi but not larger than the zone', () => {
    expect(placeImage({ w: 1200, h: 600 }, front, 300)).toMatchObject({ x: 0, w: 101.6, h: 50.8 })
    expect(placeImage({ w: 9000, h: 3000 }, front, 300).w).toBeCloseTo(front.zone.w)
  })
  it('an empty text disappears', () => {
    expect(dropEmpty([text({ text: ' ' }), image()], null)).toHaveLength(1)
    expect(dropEmpty([text({ text: '' })], 't')).toHaveLength(1)
  })
  it('one gesture is one step back', () => {
    let h: History<number> = { past: [], now: 0, future: [], key: null }
    for (const n of [1, 2, 3]) h = historyReducer(h, { type: 'set', update: () => n, key: 'drag' })
    h = historyReducer(h, { type: 'set', update: () => 4 })
    h = historyReducer(h, { type: 'undo' })
    expect(h.now).toBe(3)
    h = historyReducer(h, { type: 'undo' })
    expect(h.now).toBe(0)
    expect(historyReducer(h, { type: 'redo' }).now).toBe(3)
  })
})

describe('text', () => {
  it('the frame follows the letters: height of a capital letter in mm', () => {
    const l = layoutText({ text: 'АБВ\nА', capMm: 70, align: 'right' }, s.fonts[0], measure)
    expect(l).toMatchObject({ w: 150, h: 190, fontSize: 100 })
    expect(l.runs.map((x) => x.x)).toEqual([-75, 25])
  })
  it('left aligned text grows to the right, the top stays', () => {
    const o = retext(text(), { text: 'АБВГ\nА' }, s.fonts, measure)
    expect([o.x - o.w / 2, o.y - o.h / 2]).toEqual([-50, 65])
  })
})

describe('text on a curve', () => {
  const font = s.fonts[0]
  const row = { text: 'АБВГД', capMm: 14, align: 'center' as const }
  it('an arc: letters stand symmetrically and turn with the line', () => {
    const l = layoutText({ ...row, curve: { kind: 'arc', bend: 90 } }, font, measure)
    expect(l.runs).toHaveLength(5)
    expect(l.runs[2].rot).toBeCloseTo(0)
    expect(l.runs[0].rot).toBeCloseTo(-l.runs[4].rot)
    expect(l.runs[0].y).toBeGreaterThan(l.runs[2].y)
    const smile = layoutText({ ...row, curve: { kind: 'arc', bend: -90 } }, font, measure)
    expect(smile.runs[0].y).toBeLessThan(smile.runs[2].y)
  })
  it('a circle keeps its diameter; a small one is crowded', () => {
    const l = layoutText({ ...row, curve: { kind: 'circle', diameterMm: 100 } }, font, measure)
    expect(l.ring!.r).toBeCloseTo(50)
    expect(l.crowded).toBe(false)
    const min = smallestCircle(row, font, measure)
    expect(layoutText({ ...row, curve: { kind: 'circle', diameterMm: min + 1 } }, font, measure).crowded).toBe(false)
    expect(layoutText({ ...row, curve: { kind: 'circle', diameterMm: min * 0.7 } }, font, measure).crowded).toBe(true)
  })
  it('another form keeps the top edge', () => {
    const o = retext(text(), { curve: { kind: 'arc', bend: 90 } }, s.fonts, measure)
    expect(o.y - o.h / 2).toBeCloseTo(65)
  })
})

describe('halftone', () => {
  const grey = (v: number, a = 255) => ({ width: 1, height: 1, data: [v, v, v, a] })
  const p = { shape: 'circle' as const, stepMm: 3, angle: 45, color: '#000000' }
  it('the covered area equals the darkness of the image', () => {
    const dots = halftoneDots(grey(127.5), 90, 90, p, 0.5)
    const area = dots.reduce((sum, d) => sum + (Math.PI * d.d ** 2) / 4, 0)
    expect(area / 8100).toBeCloseTo(0.5, 1)
  })
  it('light and transparent places have no dots', () => {
    expect(halftoneDots(grey(250), 30, 30, p, 0.5)).toHaveLength(0)
    expect(halftoneDots(grey(0, 0), 30, 30, p, 0.5)).toHaveLength(0)
  })
  it('the step stays when the image grows', () => {
    expect(halftoneDots(grey(0), 60, 60, p, 0.5).length / halftoneDots(grey(0), 30, 30, p, 0.5).length).toBeCloseTo(4, 0)
  })
  it('«Кольори малюнка»: a dot takes the colour of its place', () => {
    expect(halftoneDots({ width: 1, height: 1, data: [200, 0, 0, 255] }, 10, 10, { ...p, color: null }, 0.5)[0].color).toBe('rgb(200,0,0)')
  })
})

describe('mock of the background removal', () => {
  it('clears what touches the edges and keeps the same colour inside', () => {
    const W = 255
    const px = [0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0]
    const data = new Uint8ClampedArray(px.flatMap((v) => (v ? [0, 0, 0, 255] : [W, W, W, 255])))
    expect(cutBackground(data, 5, 5)).toBeCloseTo(16 / 25)
    expect(data[12 * 4 + 3]).toBe(255)
    expect(data[3]).toBe(0)
  })
})

describe('layouts of the manager (Pd-Admin-Shirt-File, Calc-Layout-Shirt)', () => {
  const ok = { ok: true, colorModel: 'RGB', pages: 1, warnings: [] }
  const file = (p = {}) => ({ id: 'f', name: 'logo.png', size: 300_000, url: 'u', pxW: 756, pxH: 756, wMm: null, hMm: null, preflight: ok, ...p })

  it('an empty rectangle keeps its width and top and takes the proportions of the file', () => {
    const o = putFile(frame(), file({ pxW: 2100, pxH: 1050 }), front, 300)
    expect([o.w, o.h, o.y - o.h / 2].map(Math.round)).toEqual([210, 105, 60])
  })
  it('a tall file stays inside the zone', () => {
    const o = putFile(frame({ w: 300 }), file({ pxW: 100, pxH: 300 }), front, 300)
    expect(o.h).toBeCloseTo(490)
    expect(o.w * 3).toBeCloseTo(490)
    expect(sideIssues('front', [o], front, s).some((i) => i.kind === 'outside')).toBe(false)
  })
  it('a file on an empty side starts with its own size', () => {
    const pdf = putFile(null, file({ pxW: null, pxH: null, wMm: 210, hMm: 297 }), front, 300)
    expect([Math.round(pdf.w), Math.round(pdf.h)]).toEqual([210, 297])
    expect(putFile(null, file(), front, 300).w).toBeCloseTo(64, 0)
  })
  it('240 dpi: a warning and the size that is good enough', () => {
    const o = frame({ file: file(), w: 80, h: 80, y: 110 })
    expect(sideIssues('sleeveLeft', [o], sleeve, s)).toMatchObject([{ kind: 'dpi', dpi: 240, blocking: false }])
    const small = shrinkToDpi(o, 300)
    expect([small.w, small.h, small.y]).toEqual([64, 64, 110])
    expect(dpiOf(small)).toBeGreaterThanOrEqual(300)
  })
  it('a layout is resized in proportion', () => {
    expect(resizeObject(frame({ file: file(), w: 80, h: 80 }), { w: 40 }).h).toBeCloseTo(40)
  })
  it('a side without a file waits for it, a side made in the editor does not', () => {
    const l = layoutsOf(allPrints({ front: [frame({ file: file() })], back: [text()], sleeveLeft: [frame()] }, geometry, s.joinMm))
    expect(l.map((x) => [x.key, layoutReady(x), layoutOk(x)])).toEqual([
      ['front', true, true],
      ['back', true, true],
      ['sleeveLeft', false, false],
    ])
    expect(l[1].extras).toEqual(['текст «АБ»'])
  })
  it('the frame and its file come back from the order when the design is gone', () => {
    const sides = { front: [frame({ file: file(), w: 64, h: 64, y: 92 })] }
    const prints = allPrints(sides, geometry, s.joinMm)
    const back = framesOf(toPlaces(prints), geometry, { id: 'd', previews: { front: 'preview' }, layouts: layoutsOf(prints) })
    expect(back.front).toMatchObject([{ w: 64, h: 64, y: 92, file: { id: 'f', name: 'logo.png', url: 'preview' } }])
    expect(layoutsOf(allPrints(back, geometry, s.joinMm))[0].files[0].dpi).toBe(300)
  })
  it('the original gets the number, the line and the side; the same names do not repeat', () => {
    const f = (label: string) => ({ label, original: 'logo.png', name: 'logo.png' })
    const item = { files: { layout: 'logo.png', imposition: null, layouts: [f('Перед'), f('Перед'), f('Спина')] } } as unknown as Parameters<typeof nameLayouts>[1][number]
    const named = nameLayouts('O-0943', nameLayouts('O-0001', [item]))
    expect(named[0].files.layouts!.map((x) => x.name)).toEqual(['O-0943_1_Перед_logo.png', 'O-0943_1_Перед_logo (2).png', 'O-0943_1_Спина_logo.png'])
  })
})
