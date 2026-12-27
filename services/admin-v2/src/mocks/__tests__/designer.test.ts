import { describe, expect, it } from 'vitest'

import { sideGeometry } from '@/features/designer/model/garment'
import { halftoneDots } from '@/features/designer/model/halftone'
import { historyReducer, type History } from '@/features/designer/model/history'
import { activeSnap, boundsOf, dpiOf, dropEmpty, fitSide, offsets, placeImage, putFile, resizeObject, shrinkToDpi, sideBounds, sideIssues, snapTo, toPlaces } from '@/features/designer/model/objects'
import { framesOf, layoutOk, layoutReady, layoutsOf } from '@/features/designer/model/layouts'
import { layoutText, type Measure, retext } from '@/features/designer/model/text'
import type { FrameObject, ImageObject, TextObject } from '@/features/designer/types'
import { shapeFor } from '@/features/garments/model/template'

import { cutBackground } from '../cutBackground'
import { nameLayouts } from '../layoutNames'
import { designSettings as s } from '../data/designs'
import { seedGarments } from '../data/garments'

const garments = seedGarments(new Date())
const shirt = (size: string, model = 'Класична') => shapeFor(garments, { groupId: 'g-tshirts', attributes: { Модель: model, Стать: 'Чоловіча' } }, size)
const M = shirt('M')
const front = sideGeometry({ key: 'front', enabled: true, maxWidth: 350, maxHeight: 450 }, M)
const sleeve = sideGeometry({ key: 'sleeveLeft', enabled: true, maxWidth: 100, maxHeight: 100 }, M)
const image = (p: Partial<ImageObject> = {}): ImageObject => ({ id: 'i', type: 'image', name: 'a.png', fileId: 'f', size: 1, url: '', pxW: 2700, pxH: 2443, keepRatio: true, cutUrl: null, halftone: null, x: 0, y: 155, w: 210, h: 190, rot: 0, ...p })
const frame = (p: Partial<FrameObject> = {}): FrameObject => ({ id: 'r', type: 'frame', file: null, x: 0, y: 208.5, w: 210, h: 297, rot: 0, ...p })
/** every letter is 100 wide and 140 high in a font of 200 */
const measure: Measure = (line, _f, em) => ({ left: 0, right: (line.length * em) / 2, ascent: em * 0.7, descent: 0 })
const text = (p: Partial<TextObject> = {}): TextObject => ({ id: 't', type: 'text', text: 'АБ', fontId: 'inter', capMm: 70, align: 'left', color: '#000000', x: 0, y: 100, w: 100, h: 70, rot: 0, ...p })

describe('prints of the board Pd-Shirt', () => {
  const caption = text({ w: 186, h: 53, y: 293.5 })
  const sides = { front: [image(), caption], sleeveLeft: [image({ w: 80, h: 80, y: 50 })], back: [] }

  it('one side with something on it is one print with a common frame', () => {
    expect(toPlaces(sides)).toEqual([
      { key: 'front', width: 210, height: 260, top: 60, dx: 0 },
      { key: 'sleeveLeft', width: 80, height: 80, top: 10, dx: 0 },
    ])
  })
  it('distances to the edges of a size M', () => {
    expect(offsets(sideBounds(sides.front)!, front)).toEqual({ top: 60, bottom: 297, left: 155, right: 155 })
    expect(offsets(sideBounds(sides.sleeveLeft)!, sleeve)).toMatchObject({ bottom: 50, left: 75, right: 75 })
  })
  it('another size changes only the distances', () => {
    const xl = sideGeometry({ key: 'front', enabled: true, maxWidth: 350, maxHeight: 450 }, shirt('XL'))
    const o = offsets(sideBounds(sides.front)!, xl)
    expect(o.left).toBe(185)
    expect(o.top).toBe(60)
  })
  it('327 dpi is good, a larger print is not', () => {
    expect(dpiOf(image())).toBe(327)
    expect(sideIssues('front', [image()], front, s)).toEqual([])
    expect(sideIssues('front', [image({ w: 300, h: 271, y: 170 })], front, s)).toMatchObject([{ kind: 'dpi', blocking: false }])
  })
  it('an object outside the zone blocks the order', () => {
    expect(sideIssues('front', [image({ x: 100 })], front, s)).toMatchObject([{ kind: 'outside', blocking: true }])
  })
})

describe('settings of the product', () => {
  it('black letters on a black shirt give a warning', () => {
    expect(sideIssues('front', [text()], front, s, '#1c1c1e')).toMatchObject([{ kind: 'contrast', blocking: false }])
    expect(sideIssues('front', [text()], front, s, '#fff')).toEqual([])
  })
  it('a shirt without a template has no measured edges, a sleeve always has', () => {
    const none = shirt('M', 'Поло')
    expect(sideGeometry({ key: 'front', enabled: true, maxWidth: 350, maxHeight: 450 }, none).measured).toBe(false)
    expect(sideGeometry({ key: 'sleeveLeft', enabled: true, maxWidth: 100, maxHeight: 100 }, none).measured).toBe(true)
  })
  it('the back is counted from its own collar', () => {
    expect(sideGeometry({ key: 'back', enabled: true, maxWidth: 350, maxHeight: 450 }, M)).toMatchObject({ originY: 41, bottomMm: 679, widthMm: 520 })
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
    expect(sideBounds(snapTo([image({ x: 40 })], 'full', front))).toMatchObject({ x: -175, w: 350 })
    expect(activeSnap([image()], front)).toBe('center')
    expect(sideBounds(snapTo([image({ w: 60, h: 60 })], 'low', sleeve))).toMatchObject({ x: -30, y: 40 })
  })
  it('the manager resizes a rectangle freely and a ready design in proportion', () => {
    expect(fitSide([frame()], { w: 148 })[0]).toMatchObject({ w: 148, h: 297, x: 0, y: 208.5 })
    const both = fitSide([image(), text({ w: 210, h: 70, y: 285 })], { w: 105 })
    expect(sideBounds(both)).toMatchObject({ x: -52.5, y: 60, w: 105, h: 130 })
  })
  it('a new image is 300 dpi but not larger than the zone', () => {
    expect(placeImage({ w: 1200, h: 600 }, front, 300)).toMatchObject({ x: 0, w: 101.6, h: 50.8 })
    expect(placeImage({ w: 9000, h: 3000 }, front, 300).w).toBeCloseTo(350)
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
    expect(l.lines.map((x) => x.x)).toEqual([-75, 25])
  })
  it('left aligned text grows to the right, the top stays', () => {
    const o = retext(text(), { text: 'АБВГ\nА' }, s.fonts, measure)
    expect([o.x - o.w / 2, o.y - o.h / 2]).toEqual([-50, 65])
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
    expect(o.h).toBeCloseTo(450)
    expect(o.w).toBeCloseTo(150)
    expect(sideIssues('front', [o], front, s).some((i) => i.kind === 'outside')).toBe(false)
  })
  it('a file on an empty side starts with its own size', () => {
    const pdf = putFile(null, file({ pxW: null, pxH: null, wMm: 210, hMm: 297 }), front, 300)
    expect([Math.round(pdf.w), Math.round(pdf.h)]).toEqual([210, 297])
    expect(putFile(null, file(), front, 300).w).toBeCloseTo(64, 0)
  })
  it('240 dpi: a warning and the size that is good enough', () => {
    const o = frame({ file: file(), w: 80, h: 80, y: 50 })
    expect(sideIssues('sleeveLeft', [o], sleeve, s)).toMatchObject([{ kind: 'dpi', dpi: 240, blocking: false }])
    const small = shrinkToDpi(o, 300)
    expect([small.w, small.h, small.y]).toEqual([64, 64, 50])
    expect(dpiOf(small)).toBeGreaterThanOrEqual(300)
  })
  it('a layout is resized in proportion', () => {
    expect(resizeObject(frame({ file: file(), w: 80, h: 80 }), { w: 40 }).h).toBeCloseTo(40)
  })
  it('a side without a file waits for it, a side made in the editor does not', () => {
    const l = layoutsOf({ front: [frame({ file: file() })], back: [text()], sleeveLeft: [frame()] })
    expect(l.map((x) => [x.key, layoutReady(x), layoutOk(x)])).toEqual([
      ['front', true, true],
      ['back', true, true],
      ['sleeveLeft', false, false],
    ])
    expect(l[1].extras).toEqual(['текст «АБ»'])
  })
  it('the frame and its file come back from the order when the design is gone', () => {
    const sides = { front: [frame({ file: file(), w: 64, h: 64, y: 92 })] }
    const back = framesOf(toPlaces(sides), [], { id: 'd', previews: { front: 'preview' }, layouts: layoutsOf(sides) })
    expect(back.front).toMatchObject([{ w: 64, h: 64, y: 92, file: { id: 'f', name: 'logo.png', url: 'preview' } }])
    expect(layoutsOf(back)[0].files[0].dpi).toBe(300)
  })
  it('the original gets the number, the line and the side; the same names do not repeat', () => {
    const f = (label: string) => ({ label, original: 'logo.png', name: 'logo.png' })
    const item = { files: { layout: 'logo.png', imposition: null, layouts: [f('Перед'), f('Перед'), f('Спина')] } } as unknown as Parameters<typeof nameLayouts>[1][number]
    const named = nameLayouts('O-0943', nameLayouts('O-0001', [item]))
    expect(named[0].files.layouts!.map((x) => x.name)).toEqual(['O-0943_1_Перед_logo.png', 'O-0943_1_Перед_logo (2).png', 'O-0943_1_Спина_logo.png'])
  })
})
