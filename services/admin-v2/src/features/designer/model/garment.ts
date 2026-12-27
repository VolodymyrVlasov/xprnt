/** The product under the design. Body: the shirt from its template, 1 unit = 1 mm; sleeves are drawn unfolded and larger. */
import type { PlaceItem } from '@/features/constructor/types'
import { shirtExtent } from '@/features/garments/model/outline'
import { BACK_NECK_DEPTH } from '@/features/garments/model/shirt'
import type { GarmentShape } from '@/features/garments/model/template'
import type { ShirtShape } from '@/features/garments/types'

import type { PlaceKey } from '../types'

export const SLEEVE_PATH = 'M-345 207C-207 46 -115 0 0 0C115 0 207 46 345 207L264 529H-264Z'
export const SLEEVE_STITCH = 'M-268 510H268'
const SLEEVE_SCALE = 2.3
const SLEEVE_HEM = 529
const SLEEVE_WIDTH = 230

/** the view of a size M with 210 mm sleeves; the others are shown larger or smaller to fill the same place */
const VIEW = { halfWidth: 420, height: 744, margin: 12 }

/** the top of the zone under the neck; a sleeve — the gap between the zone and the hem */
export const ZONE_TOP_MM = 22
export const SLEEVE_GAP_MM = 40

export interface SideGeometry {
  key: PlaceKey
  sleeve: boolean
  shape: ShirtShape
  /** the same shirt with its photos */
  garment: GarmentShape
  /** false — no template for this shirt: the distances to its edges are not known */
  measured: boolean
  view: { x: number; y: number; w: number; h: number }
  /** size of texts and handles against a size M, so they look the same on every size */
  ui: number
  /** units of the drawing per mm and the zero of y */
  scale: number
  originY: number
  /** mm: the side from edge to edge, from the zero of y to the bottom edge */
  widthMm: number
  bottomMm: number
  zone: { x: number; y: number; w: number; h: number }
}

/** the 3D shirt turned to a side, radians; the left sleeve of the person is to the right of the viewer */
export const SIDE_YAW: Record<PlaceKey, number> = { front: 0, back: Math.PI, sleeveLeft: -1.25, sleeveRight: 1.25 }

export const isSleeve = (key: PlaceKey) => key === 'sleeveLeft' || key === 'sleeveRight'

export function sideGeometry(place: PlaceItem, garment: GarmentShape): SideGeometry {
  const { shape, measured } = garment
  const { key, maxWidth: w, maxHeight: h } = place
  if (isSleeve(key)) {
    const gap = place.zoneTop ?? SLEEVE_GAP_MM
    return {
      key,
      sleeve: true,
      shape,
      garment,
      measured: true,
      view: { x: -360, y: -12, w: 720, h: 612 },
      ui: 1,
      scale: SLEEVE_SCALE,
      originY: SLEEVE_HEM - (gap + h) * SLEEVE_SCALE,
      widthMm: SLEEVE_WIDTH,
      bottomMm: gap + h,
      zone: { x: -w / 2, y: 0, w, h },
    }
  }
  const neck = key === 'back' ? BACK_NECK_DEPTH : shape.neckDepth
  const k = Math.max((shirtExtent(garment).half + 17) / VIEW.halfWidth, (shape.length + 2 * VIEW.margin) / VIEW.height)
  return {
    key,
    sleeve: false,
    shape,
    garment,
    measured,
    view: { x: -VIEW.halfWidth * k, y: -VIEW.margin * k, w: 2 * VIEW.halfWidth * k, h: VIEW.height * k },
    ui: k,
    scale: 1,
    originY: neck,
    widthMm: shape.width,
    bottomMm: shape.length - neck,
    zone: { x: -w / 2, y: place.zoneTop ?? ZONE_TOP_MM, w, h },
  }
}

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
