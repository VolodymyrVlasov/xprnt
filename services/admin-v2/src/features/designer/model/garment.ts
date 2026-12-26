/** The drawn T-shirt: outlines of a size M (520 × 720 mm), 1 unit = 1 mm; sleeves are drawn unfolded and larger. */
import type { PlaceItem } from '@/features/constructor/types'

import type { DesignSettings, PlaceKey } from '../types'

const FRONT = 'M-90 0C-75 110 75 110 90 0L215 42C250 55 266 78 282 108L400 270L298 335L260 262V704Q260 720 244 720H-244Q-260 720 -260 704V262L-298 335L-400 270L-282 108C-266 78 -250 55 -215 42Z'
const BACK = 'M-90 0C-70 28 70 28 90 0L215 42C250 55 266 78 282 108L400 270L298 335L260 262V704Q260 720 244 720H-244Q-260 720 -260 704V262L-298 335L-400 270L-282 108C-266 78 -250 55 -215 42Z'
const SEAMS = 'M-260 262C-262 220 -268 180 -278 150M260 262C262 220 268 180 278 150M-388 262-292 324M388 262 292 324M-259 706H259'
const COLLAR = 'M-108 6C-86 138 86 138 108 6'
const BACK_COLLAR = 'M-108 6C-84 46 84 46 108 6'
const SLEEVE = 'M-345 207C-207 46 -115 0 0 0C115 0 207 46 345 207L264 529H-264Z'

const DRAWN = { widthMm: 520, lengthMm: 720 }
const NECK = 103
const BACK_NECK = 21
const SLEEVE_SCALE = 2.3
const SLEEVE_HEM = 529
const SLEEVE_WIDTH = 230

/** the top of the zone under the neck; a sleeve — the gap between the zone and the hem */
export const ZONE_TOP_MM = 22
export const SLEEVE_GAP_MM = 40

/** photo of a side in one colour; lines are parts of its width and height: both edges of the product and the neck */
export interface PlacePhoto {
  imageId: string
  url: string
  pxW: number
  pxH: number
  left: number
  right: number
  neck: number
}
export type ZonePlace = PlaceItem & {
  /** the top of the zone from the neck; on a sleeve — the gap between the zone and the hem */
  zoneTop?: number
  /** width of the product of the default size, mm: the scale of the photo */
  productWidth?: number
  /** colour of the product → photo */
  photos?: Record<string, PlacePhoto>
}

export interface SideGeometry {
  key: PlaceKey
  sleeve: boolean
  /** drawing: stretched to the size of the shirt */
  paths: { d: string; fold?: boolean }[]
  stretch: string
  /** instead of the drawing, units of the drawing */
  photo?: { url: string; x: number; y: number; w: number; h: number }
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

export const isSleeve = (key: PlaceKey) => key === 'sleeveLeft' || key === 'sleeveRight'

export function sideGeometry(place: ZonePlace, own: { widthMm: number; lengthMm: number }, color?: string | null, base = own): SideGeometry {
  const { key, maxWidth: w, maxHeight: h } = place
  if (isSleeve(key)) {
    const gap = place.zoneTop ?? SLEEVE_GAP_MM
    return {
      key,
      sleeve: true,
      paths: [{ d: SLEEVE }, { d: 'M-268 510H268', fold: true }],
      stretch: '',
      view: { x: -360, y: -12, w: 720, h: 612 },
      ui: 1,
      scale: SLEEVE_SCALE,
      originY: SLEEVE_HEM - (gap + h) * SLEEVE_SCALE,
      widthMm: SLEEVE_WIDTH,
      bottomMm: gap + h,
      zone: { x: -w / 2, y: 0, w, h },
    }
  }
  // a width measured on the photo moves all sizes with it
  const size = { ...own, widthMm: own.widthMm * ((place.productWidth ?? base.widthMm) / base.widthMm) }
  const sx = size.widthMm / DRAWN.widthMm
  const sy = size.lengthMm / DRAWN.lengthMm
  const k = Math.max(sx, sy)
  const neck = key === 'back' ? BACK_NECK : NECK
  const zone = { x: -w / 2, y: place.zoneTop ?? ZONE_TOP_MM, w, h }
  const photo = place.photos?.[color ?? '']
  if (photo && photo.right > photo.left) {
    // the picture is stretched like the drawing: across by the width, down by the length of the size
    const px = size.widthMm / ((photo.right - photo.left) * photo.pxW)
    const py = (px * sy) / sx
    const at = { url: photo.url, x: (-(photo.left + photo.right) / 2) * photo.pxW * px, y: 0, w: photo.pxW * px, h: photo.pxH * py }
    return { key, sleeve: false, paths: [], stretch: '', photo: at, view: { x: at.x, y: 0, w: at.w, h: at.h }, ui: Math.max(at.w / 840, at.h / 744), scale: 1, originY: photo.neck * at.h, widthMm: size.widthMm, bottomMm: size.lengthMm - neck * sy, zone }
  }
  return {
    key,
    sleeve: false,
    paths: key === 'back' ? [{ d: BACK }, { d: BACK_COLLAR, fold: true }, { d: SEAMS, fold: true }] : [{ d: BACK }, { d: FRONT }, { d: COLLAR, fold: true }, { d: SEAMS, fold: true }],
    stretch: `scale(${sx} ${sy})`,
    view: { x: -420 * k, y: -12 * k, w: 840 * k, h: 744 * k },
    ui: k,
    scale: 1,
    originY: neck * sy,
    widthMm: size.widthMm,
    bottomMm: size.lengthMm - neck * sy,
    zone,
  }
}

export const shirtSize = (s: DesignSettings['shirt'], size: string | null | undefined) => s.sizes[size ?? ''] ?? s.sizes[s.defaultSize]

/** black or white text on this fabric */
export function isDark(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16)
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 128
}

/** everything in mm lives in a group with this transform */
export const mmTransform = (g: SideGeometry) => `translate(0 ${g.originY}) scale(${g.scale})`
