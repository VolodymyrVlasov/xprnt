/** «Лекало» of a flat product: a sheet or a sticker, built from the numbers of the calculator. mm, 0 — the axis and the top of the cut line. */
import type { DesignScene } from '@/features/constructor/types'

import type { DesignObject, ImageObject, StickerCut } from '../types'

export type BlankScene = Extract<DesignScene, { kind: 'sheet' }>

export interface Shape {
  x: number
  y: number
  w: number
  h: number
  r: number
}
/** the cut line moved outside by `grow` mm (negative — inside); a sharp corner stays sharp */
export function blankShape(s: BlankScene, grow = 0): Shape {
  const w = Math.max(0, s.width + 2 * grow)
  const h = Math.max(0, s.height + 2 * grow)
  const r = s.round ? Math.min(w, h) / 2 : s.radius > 0 ? Math.max(0, s.radius + grow) : 0
  return { x: -w / 2, y: -grow, w, h, r: Math.min(r, w / 2, h / 2) }
}
export function shapePath({ x, y, w, h, r }: Shape): string {
  if (r <= 0) return `M${x} ${y}h${w}v${h}h${-w}Z`
  const a = `a${r} ${r} 0 0 1`
  return `M${x + r} ${y}h${w - 2 * r}${a} ${r} ${r}v${h - 2 * r}${a} ${-r} ${r}h${2 * r - w}${a} ${-r} ${-r}v${2 * r - h}${a} ${r} ${-r}Z`
}
export function insideShape(px: number, py: number, s: Shape, eps = 0.05): boolean {
  const dx = Math.max(s.x + s.r - px, 0, px - (s.x + s.w - s.r))
  const dy = Math.max(s.y + s.r - py, 0, py - (s.y + s.h - s.r))
  if (px < s.x - eps || py < s.y - eps || px > s.x + s.w + eps || py > s.y + s.h + eps) return false
  return Math.hypot(dx, dy) <= s.r + eps
}

// ---------------------------------------------------------------- stickers of a pack
/** the picture goes this far over the contour of its sticker */
export const STICKER_BLEED = 1
export const STICKER_RADIUS = 3
export type Sticker = ImageObject & { cut: StickerCut }
export const isSticker = (o: DesignObject): o is Sticker => o.type === 'image' && Boolean(o.cut)

export function stickerShape(o: Pick<Sticker, 'x' | 'y' | 'w' | 'h' | 'cut'>, grow = 0): Shape {
  const w = o.w + 2 * grow
  const h = o.h + 2 * grow
  const r = o.cut.shape === 'circle' ? Math.min(w, h) / 2 : o.cut.shape === 'round' ? o.cut.radius + grow : 0
  return { x: o.x - w / 2, y: o.y - h / 2, w, h, r: Math.max(0, Math.min(r, w / 2, h / 2)) }
}
/** between two contours, mm; 0 — they cross. A rounded rectangle is its core grown by the radius. */
export function contourGap(a: Shape, b: Shape): number {
  const dx = Math.max(0, a.x + a.r - (b.x + b.w - b.r), b.x + b.r - (a.x + a.w - a.r))
  const dy = Math.max(0, a.y + a.r - (b.y + b.h - b.r), b.y + b.r - (a.y + a.h - a.r))
  return Math.max(0, Math.hypot(dx, dy) - a.r - b.r)
}
const SHAPE_WORD: Record<StickerCut['shape'], string> = { rect: 'прямий', round: 'заокругл.', circle: 'круг' }
/** «Наліпка 2 · круг»: stickers are counted from the first one added; null — not a sticker */
export function stickerName(o: DesignObject, all: DesignObject[]): string | null {
  return isSticker(o) ? `Наліпка ${all.filter(isSticker).findIndex((x) => x.id === o.id) + 1} · ${SHAPE_WORD[o.cut.shape]}` : null
}
/** a circle has one size */
export const squared = <T extends DesignObject>(o: T, from?: DesignObject): T => {
  if (!isSticker(o) || o.cut.shape !== 'circle' || o.w === o.h) return o
  // the side that was changed leads
  const d = from && from.w !== o.w ? o.w : from && from.h !== o.h ? o.h : Math.min(o.w, o.h)
  return { ...o, w: d, h: d }
}
/** the first free place for a new sticker, row by row; the middle of the sheet when there is none */
export function freeSpot(s: BlankScene, others: DesignObject[], w: number, h: number): { x: number; y: number } {
  const box = blankShape(s, -s.safeMm)
  const taken = others.filter(isSticker).map((o) => stickerShape(o))
  for (let top = box.y; top + h <= box.y + box.h + 0.05; top += 1)
    for (let left = box.x; left + w <= box.x + box.w + 0.05; left += 1) {
      const at = { x: left, y: top, w, h, r: 0 }
      if (taken.every((t) => contourGap(at, t) >= s.gapMm - 0.05)) return { x: left + w / 2, y: top + h / 2 }
    }
  return { x: 0, y: s.height / 2 }
}
