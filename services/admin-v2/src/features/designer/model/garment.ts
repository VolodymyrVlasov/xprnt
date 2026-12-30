/** The product under the design, 1 unit = 1 mm: sides of a shirt from its template, the unrolled wall of a cup, a canvas with its folded edges. */
import type { DesignScene, PrintLimit } from '@/features/constructor/types'
import { insideField, inset, seamOutline, shirtExtent } from '@/features/garments/model/outline'
import { BACK_NECK_DEPTH, type Point } from '@/features/garments/model/shirt'
import { type GarmentShape, shapeFor } from '@/features/garments/model/template'
import type { GarmentTemplate } from '@/features/garments/types'

import type { PlaceKey } from '../types'
import { type BlankScene, blankShape } from './blank'

/** an unfolded sleeve, drawn larger than life: these units are not millimetres */
export const SLEEVE_PATH = 'M-345 207C-207 46 -115 0 0 0C115 0 207 46 345 207L264 529H-264Z'
export const SLEEVE_STITCH = 'M-268 510H268'
const SLEEVE = { scale: 2.3, hem: 529, stitch: 510, widthMm: 230 }

/** the view of a size M with 210 mm sleeves; the others are shown larger or smaller to fill the same place */
const VIEW = { halfWidth: 420, height: 744, margin: 12 }
/** the first print hangs this far under the neck */
const NECK_GAP_MM = 22
/** the part of the height left for the numbers under a cup and beside a canvas */
const CUP_VIEW = { w: 1.27, h: 0.92 }

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}
export type SideKind = 'body' | 'sleeve' | 'cup' | 'canvas' | 'blank'
export interface SideGeometry {
  key: PlaceKey
  kind: SideKind
  /** body and sleeve: the shirt of the template */
  garment: GarmentShape | null
  cup: Extract<DesignScene, { kind: 'cup' }> | null
  canvas: Extract<DesignScene, { kind: 'canvas' }> | null
  /** a sheet or a sticker */
  blank: BlankScene | null
  /** colour under the print, hex */
  fill: string
  /** false — no template for this shirt: the distances to its edges are not known */
  measured: boolean
  view: Rect
  /** size of texts and handles against a size M, so they look the same on every size */
  ui: number
  /** units of the drawing per mm and the zero of y */
  scale: number
  originY: number
  /** mm: the side from edge to edge, from the zero of y to the bottom edge */
  widthMm: number
  bottomMm: number
  /** where a print may be, mm; a shirt has a curved field, the others a rectangle */
  field: Point[]
  /** the largest rectangle on the axis inside the field: quick positions and new objects */
  zone: Rect
  /** a cup and a canvas are printed as one sheet and cut by the field; everything on a shirt must be inside it */
  sheet: boolean
  limit: PrintLimit | null
  /** the same side of the other ordered sizes */
  others: { size: string; field: Point[] }[]
}

/** the 3D shirt turned to a side, radians; the left sleeve of the person is to the right of the viewer */
export const SIDE_YAW: Partial<Record<PlaceKey, number>> = { front: 0, back: Math.PI, sleeveLeft: -1.25, sleeveRight: 1.25 }

export const isSleeve = (key: PlaceKey) => key === 'sleeveLeft' || key === 'sleeveRight'
export const circumference = (c: { diameterMm: number }) => Math.PI * c.diameterMm

// ---------------------------------------------------------------- the print field
const rectOf = (r: Rect): Point[] => [
  [r.x, r.y],
  [r.x + r.w, r.y],
  [r.x + r.w, r.y + r.h],
  [r.x, r.y + r.h],
]
/** SLEEVE_PATH down to its stitch, mm */
const sleeveOutline = (): Point[] => {
  const n = 16
  const at = (p: number[], t: number) => (1 - t) ** 3 * p[0] + 3 * (1 - t) ** 2 * t * p[1] + 3 * (1 - t) * t * t * p[2] + t ** 3 * p[3]
  const right = Array.from({ length: n + 1 }, (_, i): Point => [at([0, 115, 207, 345], i / n), at([0, 0, 46, 207], i / n)])
  // the side runs from 345, 207 to 264, 529 and is cut by the stitch
  const low: Point = [264 + ((529 - SLEEVE.stitch) * (345 - 264)) / (529 - 207), SLEEVE.stitch]
  const half = [...right.slice(1), low]
  return [[0, 0] as Point, ...half, ...half.map(([x, y]): Point => [-x, y]).reverse()].map(([x, y]): Point => [x / SLEEVE.scale, y / SLEEVE.scale])
}

/** mm from the zero of the side */
function shirtField(garment: GarmentShape, key: PlaceKey, gapMm: number): Point[] {
  if (isSleeve(key)) return inset(sleeveOutline(), gapMm)
  const side = key === 'back' ? 'back' : 'front'
  const zero = side === 'back' ? BACK_NECK_DEPTH : garment.shape.neckDepth
  return inset(seamOutline(garment, side), gapMm).map(([x, y]): Point => [x, y - zero])
}

/** left and right border of a field at a height; null — above or below it */
export function fieldAt(field: Point[], y: number): number | null {
  let half = Infinity
  field.forEach(([ax, ay], i) => {
    const [bx, by] = field[(i + 1) % field.length]
    if (ay > y !== by > y) half = Math.min(half, Math.abs(ax + ((y - ay) / (by - ay)) * (bx - ax)))
  })
  return Number.isFinite(half) ? half : null
}

function zoneIn(field: Point[], top: number): Rect {
  const bottom = Math.max(...field.map((p) => p[1]))
  let half = Infinity
  for (let y = top; y < bottom; y += 2) half = Math.min(half, fieldAt(field, y) ?? half)
  const w = Math.max(10, Math.floor(half) * 2)
  return { x: -w / 2, y: top, w, h: Math.max(10, Math.floor(bottom - top)) }
}

// ---------------------------------------------------------------- sides
type ShirtScene = Extract<DesignScene, { kind: 'shirt' }>
function shirtSide(key: PlaceKey, scene: ShirtScene, garment: GarmentShape, others: { size: string; garment: GarmentShape }[]): SideGeometry {
  const { shape, measured } = garment
  const field = shirtField(garment, key, scene.seamGapMm)
  const common = { key, garment, cup: null, canvas: null, blank: null, fill: scene.fill, field, sheet: false, limit: scene.limit }
  if (isSleeve(key)) {
    const bottomMm = SLEEVE.hem / SLEEVE.scale
    return {
      ...common,
      kind: 'sleeve',
      // every size has the same drawing of the sleeve
      others: [],
      measured: true,
      view: { x: -360, y: -12, w: 720, h: 612 },
      ui: 1,
      scale: SLEEVE.scale,
      originY: 0,
      widthMm: SLEEVE.widthMm,
      bottomMm,
      zone: zoneIn(field, 60),
    }
  }
  const neck = key === 'back' ? BACK_NECK_DEPTH : shape.neckDepth
  const k = Math.max((shirtExtent(garment).half + 17) / VIEW.halfWidth, (shape.length + 2 * VIEW.margin) / VIEW.height)
  return {
    ...common,
    kind: 'body',
    others: others.map((o) => ({ size: o.size, field: shirtField(o.garment, key, scene.seamGapMm) })),
    measured,
    view: { x: -VIEW.halfWidth * k, y: -VIEW.margin * k, w: 2 * VIEW.halfWidth * k, h: VIEW.height * k },
    ui: k,
    scale: 1,
    originY: neck,
    widthMm: shape.width,
    bottomMm: shape.length - neck,
    zone: zoneIn(field, NECK_GAP_MM),
  }
}

function cupSide(cup: Extract<DesignScene, { kind: 'cup' }>): SideGeometry {
  const zone = { x: -cup.printWidthMm / 2, y: 0, w: cup.printWidthMm, h: cup.printHeightMm }
  const c = circumference(cup)
  const w = c * CUP_VIEW.w
  const h = w * CUP_VIEW.h * 0.62
  return {
    key: 'wrap',
    kind: 'cup',
    garment: null,
    cup,
    canvas: null,
    blank: null,
    fill: '#ffffff',
    measured: true,
    view: { x: -w / 2, y: cup.heightMm / 2 - h * 0.47, w, h },
    ui: w / 860,
    scale: 1,
    originY: (cup.heightMm - cup.printHeightMm) / 2,
    widthMm: zone.w,
    bottomMm: zone.h,
    field: rectOf(zone),
    zone,
    sheet: true,
    limit: null,
    others: [],
  }
}

function canvasSide(canvas: Extract<DesignScene, { kind: 'canvas' }>): SideGeometry {
  const { width, height, wrapMm } = canvas
  const zone = { x: -width / 2 - wrapMm, y: -wrapMm, w: width + 2 * wrapMm, h: height + 2 * wrapMm }
  const h = zone.h * 1.24
  const w = Math.max(zone.w * 1.4, h * 0.9)
  return {
    key: 'face',
    kind: 'canvas',
    garment: null,
    cup: null,
    canvas,
    blank: null,
    fill: '#ffffff',
    measured: true,
    view: { x: -w / 2, y: zone.y - h * 0.08, w, h },
    ui: Math.max(w / 1000, h / 760),
    scale: 1,
    originY: 0,
    widthMm: width,
    bottomMm: height,
    field: rectOf(zone),
    zone,
    sheet: true,
    limit: null,
    others: [],
  }
}

/** a side of a flat product: the field is the cut line with the bleed, the distances are counted from the cut line */
function blankSide(key: PlaceKey, blank: BlankScene): SideGeometry {
  const zone = blankShape(blank, blank.bleedMm)
  const pad = Math.max(zone.w, zone.h) * 0.14
  const view = { x: zone.x - pad, y: zone.y - pad, w: zone.w + 2 * pad, h: zone.h + 2 * pad }
  return {
    key,
    kind: 'blank',
    garment: null,
    cup: null,
    canvas: null,
    blank,
    fill: '#ffffff',
    measured: true,
    view,
    // units of the drawing per pixel of an ordinary window, so the handles look the same on every size
    ui: Math.max(view.w / 800, view.h / 620),
    scale: 1,
    originY: 0,
    widthMm: blank.width,
    bottomMm: blank.height,
    field: rectOf(zone),
    zone: { x: zone.x, y: zone.y, w: zone.w, h: zone.h },
    sheet: true,
    limit: null,
    others: [],
  }
}

/** the sides that are printed on, in the order of the product; `size` — another size of the same shirt */
export function sidesOf(scene: DesignScene | null | undefined, templates: GarmentTemplate[], size?: string | null): Map<PlaceKey, SideGeometry> {
  if (!scene) return new Map()
  if (scene.kind === 'cup') return new Map([['wrap', cupSide(scene)]])
  if (scene.kind === 'canvas') return new Map([['face', canvasSide(scene)]])
  if (scene.kind === 'sheet') return new Map((['sheetFront', 'sheetBack'] as const).slice(0, scene.sides).map((k) => [k, blankSide(k, scene)]))
  const now = size ?? scene.size
  const garment = shapeFor(templates, scene.item, now)
  const others = scene.sizes.filter((s) => s !== now).map((s) => ({ size: s, garment: shapeFor(templates, scene.item, s) }))
  return new Map(SIDE_ORDER.filter((k) => scene.keys.includes(k)).map((k) => [k, shirtSide(k, scene, garment, others)]))
}
export const SIDE_ORDER: PlaceKey[] = ['front', 'back', 'sleeveLeft', 'sleeveRight', 'wrap', 'face', 'sheetFront', 'sheetBack']

export { insideField }
export type { Point }

/** «#fff» and «#ffffff» → 0–255 */
export function rgb(hex: string): [number, number, number] {
  const full = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1)
  const n = parseInt(full, 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}
/** black or white text on this fabric */
export function isDark(hex: string): boolean {
  const [r, g, b] = rgb(hex)
  return 0.299 * r + 0.587 * g + 0.114 * b < 128
}

/** everything in mm lives in a group with this transform */
export const mmTransform = (g: SideGeometry) => `translate(0 ${g.originY}) scale(${g.scale})`
export const pathOf = (points: Point[]) => `M${points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`
