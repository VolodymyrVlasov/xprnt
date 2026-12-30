/** Geometry of a design: frames, positions, what goes to the calculator, what to warn about. Plain TS. */
import { fitsLimit, limitScale, placeId } from '@/features/constructor/model/places'
import type { PrintLimit } from '@/features/constructor/types'

import type { CanvasEdges, DesignFile, DesignFont, DesignObject, DesignSettings, DesignSides, FilePreflight, FrameObject, ImageObject, PlaceKey, TextObject } from '../types'
import { blankShape, contourGap, insideShape, isSticker, stickerShape } from './blank'
import { circumference, fieldAt, insideField, type Point, type Rect, rgb, SIDE_ORDER, type SideGeometry } from './garment'
import { fontOf, layoutText, type Measure, measureInk, smallestCircle } from './text'

export type { Rect }
const EPS = 0.05
export const round1 = (n: number) => Math.round(n * 10) / 10

/** the rectangle around a rotated object */
export function boundsOf(o: Pick<DesignObject, 'x' | 'y' | 'w' | 'h' | 'rot'>): Rect {
  const a = (o.rot * Math.PI) / 180
  const c = Math.abs(Math.cos(a))
  const s = Math.abs(Math.sin(a))
  const w = o.w * c + o.h * s
  const h = o.w * s + o.h * c
  return { x: o.x - w / 2, y: o.y - h / 2, w, h }
}

/** four corners of the object itself, clockwise */
const cornersOf = (o: Pick<DesignObject, 'x' | 'y' | 'w' | 'h' | 'rot'>): Point[] => {
  const a = (o.rot * Math.PI) / 180
  const [c, s] = [Math.cos(a), Math.sin(a)]
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]): Point => {
    const [x, y] = [(i * o.w) / 2, (j * o.h) / 2]
    return [o.x + x * c - y * s, o.y + x * s + y * c]
  })
}

/** the common frame of several objects */
export function sideBounds(objects: DesignObject[] | undefined): Rect | null {
  if (!objects?.length) return null
  const all = objects.map(boundsOf)
  const x = Math.min(...all.map((b) => b.x))
  const y = Math.min(...all.map((b) => b.y))
  return { x, y, w: Math.max(...all.map((b) => b.x + b.w)) - x, h: Math.max(...all.map((b) => b.y + b.h)) - y }
}

// ---------------------------------------------------------------- prints of a side
export type Geometry = ReadonlyMap<PlaceKey, SideGeometry>

/** what is printed and pressed at once */
export interface Print {
  key: PlaceKey
  part?: number
  objects: DesignObject[]
  rect: Rect
}

const gapOf = (a: Rect, b: Rect) => Math.hypot(Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w), Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h))

/**
 * Objects closer than `joinMm` are one print while their common frame fits the machines; every frame of the manager is a
 * print of its own. Objects that lie one over another are always one print, even a too large one.
 */
export function printsOf(key: PlaceKey, objects: DesignObject[] | undefined, g: SideGeometry | undefined, joinMm: number): Print[] {
  if (!objects?.length) return []
  // a cup and a canvas are one sheet, whatever is on it
  if (g?.sheet) return [{ key, objects, rect: g.zone }]
  let groups = objects.map((o) => [o])
  for (;;) {
    let best: { a: number; b: number; gap: number } | null = null
    for (let a = 0; a < groups.length; a++)
      for (let b = a + 1; b < groups.length; b++) {
        if (groups[a][0].type === 'frame' || groups[b][0].type === 'frame') continue
        const [x, y] = [sideBounds(groups[a])!, sideBounds(groups[b])!]
        const gap = gapOf(x, y)
        const all = sideBounds([...groups[a], ...groups[b]])!
        if (gap > 0 && (gap >= joinMm || !fitsLimit(all.w, all.h, g?.limit))) continue
        if (!best || gap < best.gap) best = { a, b, gap }
      }
    if (!best) break
    const { a, b } = best
    // the lower layer gives the number, the layers keep their order
    const joined = objects.filter((o) => groups[a].includes(o) || groups[b].includes(o))
    groups = groups.flatMap((x, i) => (i === a ? [joined] : i === b ? [] : [x]))
  }
  return groups.map((x, i) => ({ key, ...(i ? { part: i + 1 } : {}), objects: x, rect: sideBounds(x)! }))
}
export const allPrints = (sides: DesignSides, geometry: Geometry, joinMm: number): Print[] => SIDE_ORDER.filter((k) => geometry.has(k)).flatMap((k) => printsOf(k, sides[k], geometry.get(k), joinMm))

export interface PrintPlace {
  key: PlaceKey
  part?: number
  width: number
  height: number
  /** the top of the frame from the zero of the side */
  top: number
  /** the centre of the frame from the axis of the product, plus to the right of the viewer */
  dx: number
}
/** what the calculator counts; the size is rounded to whole millimetres */
export const toPlaces = (prints: Print[]): PrintPlace[] =>
  prints.map(({ key, part, rect: b }) => ({ key, ...(part ? { part } : {}), width: Math.max(1, Math.round(b.w)), height: Math.max(1, Math.round(b.h)), top: Math.round(b.y), dx: Math.round(b.x + b.w / 2) }))
export { placeId }

const covers = (b: Rect, z: Rect) => b.x <= z.x + EPS && b.y <= z.y + EPS && b.x + b.w >= z.x + z.w - EPS && b.y + b.h >= z.y + z.h - EPS
export const insideZone = (b: Rect, z: Rect) => covers(z, b)
/** on a shirt nothing may cross the field; a cup and a canvas are cut by it, only letters must stay inside */
const insideSide = (o: DesignObject, g: SideGeometry, field = g.field) => (g.sheet ? o.type !== 'text' || insideZone(boundsOf(o), g.zone) : insideField(cornersOf(o), field))
export const isOutside = (o: DesignObject, g: SideGeometry) => !insideSide(o, g)

/** distances the «Розміри» button and the fields show */
export function offsets(b: Rect, g: SideGeometry) {
  return { top: b.y, bottom: g.bottomMm - b.y - b.h, left: b.x + g.widthMm / 2, right: g.widthMm / 2 - b.x - b.w }
}

/** moves the object so that its frame starts there */
export function placeBounds<T extends DesignObject>(o: T, at: { left?: number; top?: number }): T {
  const b = boundsOf(o)
  return { ...o, x: at.left === undefined ? o.x : o.x + at.left - b.x, y: at.top === undefined ? o.y : o.y + at.top - b.y }
}

const MIN_MM = 1
/** width and height change apart: an empty rectangle of the manager, an image with the proportions unlocked */
export const isFree = (o: DesignObject) => (o.type === 'frame' ? !o.file : o.type === 'image' && (!o.keepRatio || Boolean(o.cut)))
/** a text and an image keep their proportions; the letters grow together with the frame of the text */
export function scaleObject<T extends DesignObject>(o: T, k: number): T {
  const f = Math.max(k, MIN_MM / Math.min(o.w, o.h))
  return { ...o, w: o.w * f, h: o.h * f, ...(o.type === 'text' ? { capMm: o.capMm * f, ...(o.curve?.kind === 'circle' ? { curve: { ...o.curve, diameterMm: o.curve.diameterMm * f } } : {}) } : {}) }
}
export function resizeObject<T extends DesignObject>(o: T, p: { w?: number; h?: number }): T {
  const b = boundsOf(o)
  const next = isFree(o) ? { ...o, w: Math.max(MIN_MM, p.w ?? o.w), h: Math.max(MIN_MM, p.h ?? o.h) } : scaleObject(o, p.w !== undefined ? p.w / o.w : p.h! / o.h)
  // the top and the centre stay: the print does not run away from the neck
  return { ...next, y: o.y + (boundsOf(next).h - b.h) / 2 }
}

/** several objects moved or resized as one */
export function fitSide(objects: DesignObject[], to: Partial<Rect>): DesignObject[] {
  const b = sideBounds(objects)
  if (!b) return objects
  const only = objects.length === 1 ? objects[0] : null
  if (only?.type === 'frame' && !only.file) {
    const w = Math.max(MIN_MM, to.w ?? only.w)
    const h = Math.max(MIN_MM, to.h ?? only.h)
    return [{ ...only, w, h, x: (to.x ?? b.x + (b.w - w) / 2) + w / 2, y: (to.y ?? b.y) + h / 2 }]
  }
  const k = to.w !== undefined ? to.w / b.w : to.h !== undefined ? to.h / b.h : 1
  const x0 = to.x ?? b.x + (b.w - b.w * k) / 2
  const y0 = to.y ?? b.y
  return objects.map((o) => ({ ...scaleObject(o, k), x: x0 + (o.x - b.x) * k, y: y0 + (o.y - b.y) * k }))
}

// ---------------------------------------------------------------- quick positions
export type SnapKey = 'center' | 'chestLeft' | 'chestRight' | 'full' | 'low' | 'left' | 'right' | 'cover' | 'fit'
export const snapLabel = (key: SnapKey, g: SideGeometry): string =>
  ({ center: 'По центру', chestLeft: 'Груди ліворуч', chestRight: 'Груди праворуч', full: 'На всю ширину', low: 'Біля низу', left: 'Ліворуч', right: 'Праворуч', cover: g.kind === 'cup' ? 'На все поле' : 'Заповнити', fit: 'Вписати' })[key]
export function snapsOf(g: SideGeometry, letters = false): SnapKey[] {
  if (g.kind === 'cup') return letters ? ['left', 'center', 'right'] : ['left', 'center', 'right', 'cover']
  if (g.kind === 'canvas') return letters ? ['center'] : ['cover', 'fit', 'center']
  if (g.blank) return letters || g.blank.cut === 'pack' ? ['center'] : ['cover', 'fit', 'center']
  if (g.kind === 'sleeve') return ['center', 'low']
  return g.key === 'front' && !letters ? ['center', 'chestLeft', 'chestRight', 'full'] : ['center', 'full']
}

const CHEST = { widthMm: 100, topMm: 50, shift: 0.18 }

/** «ліворуч» on a shirt is over the heart of the person who wears it; on a cup — of the person who looks at it */
export function snapTo(objects: DesignObject[], key: SnapKey, g: SideGeometry): DesignObject[] {
  const b = sideBounds(objects)
  if (!b) return objects
  const z = g.zone
  /** in the middle of a rectangle */
  const middle = (k: number, r: Rect) => fitSide(objects, { w: b.w * k, h: b.h * k, x: r.x + (r.w - b.w * k) / 2, y: r.y + (r.h - b.h * k) / 2 })
  if (key === 'cover') return middle(Math.max(z.w / b.w, z.h / b.h), z)
  // «Вписати» on a flat product is inside the safe field
  if (key === 'fit' && g.blank) {
    const safe = blankShape(g.blank, -g.blank.safeMm)
    return middle(Math.min(safe.w / b.w, safe.h / b.h), safe)
  }
  if (key === 'fit') return middle(Math.min(g.widthMm / b.w, g.bottomMm / b.h), { x: -g.widthMm / 2, y: 0, w: g.widthMm, h: g.bottomMm })
  if (key === 'center' && (g.kind === 'canvas' || g.blank)) return middle(1, g.blank?.cut === 'pack' ? { ...z, x: -b.w / 2, w: b.w } : z)
  if (key === 'center') return fitSide(objects, { x: -b.w / 2 })
  if (key === 'left' || key === 'right') {
    const cx = ((key === 'left' ? -1 : 1) * (g.cup ? circumference(g.cup) : g.widthMm)) / 4
    return fitSide(objects, { x: Math.max(z.x, Math.min(cx - b.w / 2, z.x + z.w - b.w)) })
  }
  if (key === 'low') return fitSide(objects, { x: -b.w / 2, y: z.y + z.h - b.h })
  if (key === 'full') {
    const k = Math.min(z.w / b.w, z.h / b.h)
    const fit = k * limitScale(b.w * k, b.h * k, g.limit)
    const [w, h] = [b.w * fit, b.h * fit]
    return fitSide(objects, { w, h, x: -w / 2, y: Math.max(z.y, Math.min(b.y, z.y + z.h - h)) })
  }
  const w = Math.min(b.w, CHEST.widthMm)
  const h = (b.h * w) / b.w
  const cx = (key === 'chestLeft' ? 1 : -1) * CHEST.shift * g.widthMm
  // the field is narrower between the sleeves than at the hem
  const half = Math.min(fieldAt(g.field, CHEST.topMm) ?? Infinity, fieldAt(g.field, CHEST.topMm + h) ?? Infinity)
  return fitSide(objects, { w, h, x: Math.max(-half, Math.min(cx - w / 2, half - w)), y: CHEST.topMm })
}
export function activeSnap(objects: DesignObject[], g: SideGeometry): SnapKey | null {
  const b = sideBounds(objects)
  if (!b) return null
  const same = (r: Rect) => Math.abs(r.x - b.x) < 0.5 && Math.abs(r.y - b.y) < 0.5 && Math.abs(r.w - b.w) < 0.5
  const own = snapsOf(g)
  // «По центру» is true for many others, so it is checked last
  return [...own.filter((k) => k !== 'center'), 'center' as const].find((k) => same(sideBounds(snapTo(objects, k, g))!)) ?? null
}

// ---------------------------------------------------------------- new objects
/** from the top of the zone to a new print: 60 mm under the neck */
export const FIRST_GAP_MM = 38
/** the first position: centred, 300 dpi, not larger than the zone and than one print; on the front and the back lower than the neck */
export function placeImage(px: { w: number; h: number } | null, g: SideGeometry, minDpi: number): Pick<ImageObject, 'x' | 'y' | 'w' | 'h' | 'rot'> {
  const z = g.zone
  const own = px ? { w: (px.w / minDpi) * 25.4, h: (px.h / minDpi) * 25.4 } : { w: z.w, h: z.h }
  const inZone = Math.min(1, z.w / own.w, z.h / own.h)
  const k = inZone * limitScale(own.w * inZone, own.h * inZone, g.limit)
  const w = own.w * k
  const h = own.h * k
  const top = g.kind === 'body' ? z.y + Math.min(FIRST_GAP_MM, z.h - h) : z.y + (z.h - h) / 2
  return { x: 0, y: top + h / 2, w, h, rot: 0 }
}
/** own size of a file, mm: of the page of a vector file, of an image at the lowest good resolution */
const ownSize = (f: Pick<DesignFile, 'pxW' | 'pxH' | 'wMm' | 'hMm'>, minDpi: number) => (f.wMm && f.hMm ? { w: f.wMm, h: f.hMm } : f.pxW && f.pxH ? { w: (f.pxW / minDpi) * 25.4, h: (f.pxH / minDpi) * 25.4 } : null)
/** proportions of the file and of the field differ less */
const SAME_SHAPE = 0.02
/** a layout on a side: an empty rectangle keeps its width and place and takes the proportions of the file */
export function putFile(now: FrameObject | null, file: DesignFile & { preflight: FilePreflight | null }, g: SideGeometry, minDpi: number): FrameObject {
  const own = ownSize(file, minDpi)
  const start = (): FrameObject => ({ id: now?.id ?? crypto.randomUUID(), type: 'frame', file, ...placeImage(own && { w: (own.w / 25.4) * minDpi, h: (own.h / 25.4) * minDpi }, g, minDpi) })
  // a sheet: the file takes the whole field when it was made for it, otherwise it is shown as a whole; a canvas is always filled
  if (g.sheet) {
    const z = g.zone
    const near = own && Math.abs((own.w / own.h) * (z.h / z.w) - 1) <= SAME_SHAPE
    return snapTo([start()], g.kind === 'canvas' || near || !own ? 'cover' : 'fit', g)[0] as FrameObject
  }
  if (!now) return start()
  if (!own) return { ...now, file }
  const z = g.zone
  const tall = (now.w * own.h) / own.w
  const inZone = Math.min(1, z.w / now.w, z.h / tall)
  const w = now.w * inZone * limitScale(now.w * inZone, tall * inZone, g.limit)
  const h = (w * own.h) / own.w
  const y = Math.max(z.y, Math.min(now.y - now.h / 2, z.y + z.h - h)) + h / 2
  return { ...now, file, w, h, x: Math.max(z.x + w / 2, Math.min(now.x, z.x + z.w - w / 2)), y }
}
/** a new object is put where it does not cover the others: under everything on the side, while there is room */
export function placeUnder(objects: DesignObject[], h: number, g: SideGeometry): number {
  const b = sideBounds(objects)
  const z = g.zone
  const top = g.sheet || (!b && g.kind === 'sleeve') ? z.y + (z.h - h) / 2 : b ? b.y + b.h + 14 : z.y + FIRST_GAP_MM
  return Math.min(top, z.y + z.h - h) + h / 2
}

// ---------------------------------------------------------------- quality
export function dpiOf(o: DesignObject): number | null {
  const px = o.type === 'image' ? o : o.type === 'frame' ? o.file : null
  if (!px?.pxW || !px.pxH) return null
  return Math.round(Math.min(px.pxW / (o.w / 25.4), px.pxH / (o.h / 25.4)))
}
/** the largest print of the file that still has the resolution, whole millimetres; the centre stays */
export function shrinkToDpi(o: FrameObject, minDpi: number): FrameObject {
  if (!o.file?.pxW || !o.file.pxH) return o
  const w = Math.max(MIN_MM, Math.floor((o.file.pxW / minDpi) * 25.4))
  return { ...o, w, h: (w * o.file.pxH) / o.file.pxW }
}

/** closer than this the letters are lost on the fabric: black on a black shirt after «Змінити виріб» */
const SAME_COLOR = 60
const colorGap = (a: string, b: string) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]))

export interface DesignIssue {
  side: PlaceKey
  objectId: string
  kind: 'outside' | 'size' | 'tooBig' | 'crowded' | 'dpi' | 'smallText' | 'contrast' | 'face' | 'folds' | 'bleed' | 'safe' | 'gap' | 'margin'
  /** the print would be cut or cannot be made: the order is not possible */
  blocking: boolean
  dpi?: number
  /** dpi: not good, but still acceptable */
  fair?: boolean
  /** size: the ordered sizes the print does not fit */
  sizes?: string[]
  limit?: PrintLimit
  /** crowded: the smallest circle, mm */
  diameterMm?: number
  /** gap: the distance that is left and the least one, mm; the name of the neighbour */
  gap?: { now: number; min: number; with: string }
}
type Checked = Pick<DesignSettings, 'minDpi' | 'lowDpi' | 'minCapMm' | 'joinMm'> & { fonts: DesignFont[] }
/** a canvas is looked at from afar */
export const goodDpi = (g: SideGeometry, s: Pick<DesignSettings, 'minDpi' | 'lowDpi'>) => (g.kind === 'canvas' ? s.lowDpi : s.minDpi)

export function sideIssues(key: PlaceKey, objects: DesignObject[] | undefined, g: SideGeometry, s: Checked, edges?: CanvasEdges, measure: Measure = measureInk): DesignIssue[] {
  if (!objects?.length) return []
  const big = g.sheet ? [] : printsOf(key, objects, g, s.joinMm).filter((p) => !fitsLimit(p.rect.w, p.rect.h, g.limit))
  const out = objects.flatMap((o): DesignIssue[] => {
    const issues: DesignIssue[] = []
    const add = (kind: DesignIssue['kind'], blocking: boolean, more?: Partial<DesignIssue>) => issues.push({ side: key, objectId: o.id, kind, blocking, ...more })
    if (isOutside(o, g)) add('outside', true)
    const sizes = g.others.filter((x) => !insideSide(o, g, x.field)).map((x) => x.size)
    if (sizes.length) add('size', true, { sizes })
    // the largest object of a print answers for its size
    const print = big.find((p) => p.objects.includes(o))
    if (print && print.objects.every((x) => x === o || x.w * x.h < o.w * o.h || (x.w * x.h === o.w * o.h && x.id > o.id))) add('tooBig', true, { limit: g.limit! })
    const dpi = dpiOf(o)
    // the dots of a halftone are drawn anew, the resolution of the file does not matter
    if (dpi !== null && dpi < goodDpi(g, s) && !(o.type === 'image' && o.halftone)) add('dpi', false, { dpi, fair: dpi >= s.lowDpi })
    if (o.type === 'text') {
      const font = fontOf(s.fonts, o.fontId)
      if (o.curve && o.text.trim() && layoutText(o, font, measure).crowded) add('crowded', true, o.curve.kind === 'circle' ? { diameterMm: smallestCircle(o, font, measure) } : {})
      if (o.capMm < s.minCapMm) add('smallText', false)
      if (!g.sheet && colorGap(o.color, g.fill) < SAME_COLOR) add('contrast', false)
    }
    return issues
  })
  if (g.blank) return [...out, ...blankIssues(key, objects, g)]
  if (g.kind !== 'canvas') return out
  // white edges of a canvas are seen only when there is a picture
  const pictures = objects.filter((o) => o.type === 'image' || (o.type === 'frame' && o.file))
  const full = (z: Rect) => pictures.some((o) => o.rot % 180 === 0 && covers(boundsOf(o), z))
  const largest = pictures.sort((a, b) => b.w * b.h - a.w * a.h)[0]
  if (!largest || full(g.zone)) return out
  const face = { x: -g.widthMm / 2, y: 0, w: g.widthMm, h: g.bottomMm }
  if (!full(face)) out.push({ side: key, objectId: largest.id, kind: 'face', blocking: false })
  else if ((edges?.mode ?? 'image') === 'image') out.push({ side: key, objectId: largest.id, kind: 'folds', blocking: false })
  return out
}

/** a flat product: letters near the cut, a background short of the bleed, stickers of a pack too close */
function blankIssues(key: PlaceKey, objects: DesignObject[], g: SideGeometry): DesignIssue[] {
  const blank = g.blank!
  const safe = blankShape(blank, -blank.safeMm)
  const out: DesignIssue[] = []
  for (const o of objects)
    if (o.type === 'text' && insideZone(boundsOf(o), g.zone) && !cornersOf(o).every(([x, y]) => insideShape(x, y, safe))) out.push({ side: key, objectId: o.id, kind: 'safe', blocking: false })
  if (blank.cut === 'pack') {
    const stickers = objects.filter(isSticker)
    stickers.forEach((o, i) => {
      const s = stickerShape(o)
      const corners = [[s.x + s.r, s.y], [s.x + s.w - s.r, s.y], [s.x + s.w, s.y + s.r], [s.x + s.w, s.y + s.h - s.r], [s.x + s.w - s.r, s.y + s.h], [s.x + s.r, s.y + s.h], [s.x, s.y + s.h - s.r], [s.x, s.y + s.r]]
      if (!corners.every(([x, y]) => insideShape(x, y, safe))) out.push({ side: key, objectId: o.id, kind: 'margin', blocking: true })
      // each pair is told once, at the later sticker
      const near = stickers.slice(0, i).map((x) => ({ x, gap: contourGap(s, stickerShape(x)) })).filter((n) => n.gap < blank.gapMm - EPS).sort((a, b) => a.gap - b.gap)[0]
      if (near) out.push({ side: key, objectId: o.id, kind: 'gap', blocking: true, gap: { now: Math.floor(near.gap * 10) / 10, min: blank.gapMm, with: `Наліпки ${stickers.indexOf(near.x) + 1}` } })
    })
    return out
  }
  if (!blank.bleedMm) return out
  const pictures = objects.filter((o) => o.type === 'image' || (o.type === 'frame' && o.file))
  const trim = blankShape(blank)
  const full = (z: Rect) => pictures.some((o) => o.rot % 180 === 0 && covers(boundsOf(o), z))
  if (full(trim) && !full(g.zone)) out.push({ side: key, objectId: pictures.sort((a, b) => b.w * b.h - a.w * a.h)[0].id, kind: 'bleed', blocking: false })
  return out
}

/** the print around an object made small enough for one print; its centre stays */
export function shrinkToLimit(all: DesignObject[], id: string, g: SideGeometry, joinMm: number): DesignObject[] {
  const print = printsOf(g.key, all, g, joinMm).find((p) => p.objects.some((o) => o.id === id))
  if (!print) return all
  const { x, y, w, h } = print.rect
  const k = limitScale(w, h, g.limit)
  const only = print.objects.length === 1 && isFree(print.objects[0])
  const next = fitSide(print.objects, { w: w * k, ...(only ? { h: h * k } : {}), x: x + (w * (1 - k)) / 2, y: y + (h * (1 - k)) / 2 })
  return all.map((o) => next.find((n) => n.id === o.id) ?? o)
}

/** the nearest place inside the field; made smaller only when it is larger than the field */
export function bringInside<T extends DesignObject>(o: T, g: SideGeometry): T {
  const z = g.zone
  const k = Math.min(1, z.w / boundsOf(o).w, z.h / boundsOf(o).h)
  const next = k < 1 ? (isFree(o) ? { ...o, w: o.w * k, h: o.h * k } : scaleObject(o, k)) : o
  const b = boundsOf(next)
  return placeBounds(next, { left: Math.max(z.x, Math.min(b.x, z.x + z.w - b.w)), top: Math.max(z.y, Math.min(b.y, z.y + z.h - b.h)) })
}

export const objectName = (o: DesignObject) => (o.type === 'text' ? o.text.replace(/\s+/g, ' ').trim() || 'Текст' : o.type === 'image' ? o.name : (o.file?.name ?? 'Друк'))
/** an empty text disappears when it is no longer edited */
export const dropEmpty = (objects: DesignObject[], keepId: string | null) => objects.filter((o) => o.type !== 'text' || o.id === keepId || o.text.trim() !== '')

export type { TextObject }
