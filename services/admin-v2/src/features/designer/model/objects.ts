/** Geometry of a design: frames, positions, what goes to the calculator, what to warn about. Plain TS. */
import type { DesignFile, DesignObject, DesignSettings, DesignSides, FilePreflight, FrameObject, ImageObject, PlaceKey, TextObject } from '../types'
import { rgb, type SideGeometry } from './garment'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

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

/** one side = one print: the common frame of everything on it */
export function sideBounds(objects: DesignObject[] | undefined): Rect | null {
  if (!objects?.length) return null
  const all = objects.map(boundsOf)
  const x = Math.min(...all.map((b) => b.x))
  const y = Math.min(...all.map((b) => b.y))
  return { x, y, w: Math.max(...all.map((b) => b.x + b.w)) - x, h: Math.max(...all.map((b) => b.y + b.h)) - y }
}

export const PLACE_ORDER: PlaceKey[] = ['front', 'back', 'sleeveLeft', 'sleeveRight']

export interface PrintPlace {
  key: PlaceKey
  width: number
  height: number
  /** the top of the frame from the neck, on a sleeve from the top of the zone */
  top: number
  /** the centre of the frame from the axis of the product, plus to the right of the viewer */
  dx: number
}

/** what the calculator counts; the size is rounded to whole millimetres */
export function toPlaces(sides: DesignSides): PrintPlace[] {
  return PLACE_ORDER.flatMap((key) => {
    const b = sideBounds(sides[key])
    return b ? [{ key, width: Math.max(1, Math.round(b.w)), height: Math.max(1, Math.round(b.h)), top: Math.round(b.y), dx: Math.round(b.x + b.w / 2) }] : []
  })
}

export const insideZone = (b: Rect, z: Rect) => b.x >= z.x - EPS && b.y >= z.y - EPS && b.x + b.w <= z.x + z.w + EPS && b.y + b.h <= z.y + z.h + EPS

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
export const isFree = (o: DesignObject) => (o.type === 'frame' ? !o.file : o.type === 'image' && !o.keepRatio)
/** a text and an image keep their proportions; the letters grow together with the frame of the text */
export function scaleObject<T extends DesignObject>(o: T, k: number): T {
  const f = Math.max(k, MIN_MM / Math.min(o.w, o.h))
  return { ...o, w: o.w * f, h: o.h * f, ...(o.type === 'text' ? { capMm: o.capMm * f } : {}) }
}
export function resizeObject<T extends DesignObject>(o: T, p: { w?: number; h?: number }): T {
  const b = boundsOf(o)
  const next = isFree(o) ? { ...o, w: Math.max(MIN_MM, p.w ?? o.w), h: Math.max(MIN_MM, p.h ?? o.h) } : scaleObject(o, p.w !== undefined ? p.w / o.w : p.h! / o.h)
  // the top and the centre stay: the print does not run away from the neck
  return { ...next, y: o.y + (boundsOf(next).h - b.h) / 2 }
}

/** the whole side moved or resized as one print (the editor of the manager) */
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
export type SnapKey = 'center' | 'chestLeft' | 'chestRight' | 'full' | 'low'
export const SNAP_LABEL: Record<SnapKey, string> = { center: 'По центру', chestLeft: 'Груди ліворуч', chestRight: 'Груди праворуч', full: 'На всю ширину', low: 'Біля низу' }
export const snapsOf = (key: PlaceKey): SnapKey[] => (key === 'front' ? ['center', 'chestLeft', 'chestRight', 'full'] : key === 'back' ? ['center', 'full'] : ['center', 'low'])

const CHEST = { widthMm: 100, topMm: 50, shift: 0.18 }

/** left and right of the person who wears the shirt: «ліворуч» is over the heart */
export function snapTo(objects: DesignObject[], key: SnapKey, g: SideGeometry): DesignObject[] {
  const b = sideBounds(objects)
  if (!b) return objects
  const z = g.zone
  if (key === 'center') return fitSide(objects, { x: -b.w / 2 })
  if (key === 'low') return fitSide(objects, { x: -b.w / 2, y: z.y + z.h - b.h })
  if (key === 'full') {
    const w = Math.min(z.w, (b.w * z.h) / b.h)
    const h = (b.h * w) / b.w
    return fitSide(objects, { w, h, x: -w / 2, y: Math.max(z.y, Math.min(b.y, z.y + z.h - h)) })
  }
  const w = Math.min(b.w, CHEST.widthMm)
  const cx = (key === 'chestLeft' ? 1 : -1) * CHEST.shift * g.widthMm
  return fitSide(objects, { w, h: (b.h * w) / b.w, x: Math.max(z.x, Math.min(cx - w / 2, z.x + z.w - w)), y: CHEST.topMm })
}
export function activeSnap(objects: DesignObject[], g: SideGeometry): SnapKey | null {
  const b = sideBounds(objects)
  if (!b) return null
  const same = (r: Rect) => Math.abs(r.x - b.x) < 0.5 && Math.abs(r.y - b.y) < 0.5 && Math.abs(r.w - b.w) < 0.5
  // «На всю ширину» and «Біля низу» are centred too, so they are checked first
  return (['full', 'low', 'chestLeft', 'chestRight', 'center'] as const).filter((k) => snapsOf(g.key).includes(k)).find((k) => same(sideBounds(snapTo(objects, k, g))!)) ?? null
}

// ---------------------------------------------------------------- new objects
/** the first position: centred, 300 dpi, not larger than the zone; on the front and the back lower than the neck */
export function placeImage(px: { w: number; h: number } | null, g: SideGeometry, minDpi: number): Pick<ImageObject, 'x' | 'y' | 'w' | 'h' | 'rot'> {
  const z = g.zone
  const own = px ? { w: (px.w / minDpi) * 25.4, h: (px.h / minDpi) * 25.4 } : { w: z.w, h: z.h }
  const k = Math.min(1, z.w / own.w, z.h / own.h)
  const w = own.w * k
  const h = own.h * k
  const top = g.sleeve ? z.y + (z.h - h) / 2 : z.y + Math.min(38, z.h - h)
  return { x: 0, y: top + h / 2, w, h, rot: 0 }
}
/** own size of a file, mm: of the page of a vector file, of an image at the lowest good resolution */
const ownSize = (f: Pick<DesignFile, 'pxW' | 'pxH' | 'wMm' | 'hMm'>, minDpi: number) => (f.wMm && f.hMm ? { w: f.wMm, h: f.hMm } : f.pxW && f.pxH ? { w: (f.pxW / minDpi) * 25.4, h: (f.pxH / minDpi) * 25.4 } : null)
/** a layout on a side: an empty rectangle keeps its width and place and takes the proportions of the file */
export function putFile(now: FrameObject | null, file: DesignFile & { preflight: FilePreflight | null }, g: SideGeometry, minDpi: number): FrameObject {
  const own = ownSize(file, minDpi)
  if (!now) return { id: crypto.randomUUID(), type: 'frame', file, ...placeImage(own && { w: (own.w / 25.4) * minDpi, h: (own.h / 25.4) * minDpi }, g, minDpi) }
  if (!own) return { ...now, file }
  const z = g.zone
  const k = Math.min(1, z.w / now.w, z.h / ((now.w * own.h) / own.w))
  const w = now.w * k
  const h = (w * own.h) / own.w
  const y = Math.max(z.y, Math.min(now.y - now.h / 2, z.y + z.h - h)) + h / 2
  return { ...now, file, w, h, x: Math.max(z.x + w / 2, Math.min(now.x, z.x + z.w - w / 2)), y }
}
/** a new text goes under everything on the side, while there is room */
export function placeUnder(objects: DesignObject[], h: number, g: SideGeometry): number {
  const b = sideBounds(objects)
  const z = g.zone
  const top = b ? b.y + b.h + 14 : g.sleeve ? z.y + (z.h - h) / 2 : z.y + 38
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
  kind: 'outside' | 'dpi' | 'smallText' | 'contrast'
  /** the print would be cut: the order is not possible */
  blocking: boolean
  dpi?: number
}
export function sideIssues(key: PlaceKey, objects: DesignObject[] | undefined, g: SideGeometry, s: Pick<DesignSettings, 'minDpi' | 'minCapMm'>, fill = ''): DesignIssue[] {
  return (objects ?? []).flatMap((o): DesignIssue[] => {
    const out: DesignIssue[] = []
    if (!insideZone(boundsOf(o), g.zone)) out.push({ side: key, objectId: o.id, kind: 'outside', blocking: true })
    const dpi = dpiOf(o)
    // the dots of a halftone are drawn anew, the resolution of the file does not matter
    if (dpi !== null && dpi < s.minDpi && !(o.type === 'image' && o.halftone)) out.push({ side: key, objectId: o.id, kind: 'dpi', blocking: false, dpi })
    if (o.type === 'text' && o.capMm < s.minCapMm) out.push({ side: key, objectId: o.id, kind: 'smallText', blocking: false })
    if (o.type === 'text' && fill && colorGap(o.color, fill) < SAME_COLOR) out.push({ side: key, objectId: o.id, kind: 'contrast', blocking: false })
    return out
  })
}

export const objectName = (o: DesignObject) => (o.type === 'text' ? o.text.replace(/\s+/g, ' ').trim() || 'Текст' : o.type === 'image' ? o.name : (o.file?.name ?? 'Друк'))
/** an empty text disappears when it is no longer edited */
export const dropEmpty = (objects: DesignObject[], keepId: string | null) => objects.filter((o) => o.type !== 'text' || o.id === keepId || o.text.trim() !== '')

export type { TextObject }
