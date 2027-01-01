import type { PreflightReport } from '@/types/orderDoc'

export interface Size {
  w: number
  h: number
}
type Frame = NonNullable<PreflightReport['frame']>

/** sizes in millimetres: everything is centred inside the stage */
export interface Placed {
  stage: Size
  page: Size
  bleed: Size
  trim: Size
  safe: Size
}

/**
 * Where a page and the lines over it go. `pdf` — the size of the page; a picture has none and is placed inside the item
 * with its bleed, as the check counts its quality. `ratio` — width to height of the picture. The item is turned the way
 * of the page.
 */
export function placePage(frame: Frame, pdf: Size | null, ratio: number): Placed {
  const turn = (ratio > 1 && frame.w < frame.h) || (ratio < 1 && frame.w > frame.h)
  const trim = turn ? { w: frame.h, h: frame.w } : { w: frame.w, h: frame.h }
  const grow = (d: number): Size => ({ w: Math.max(0, trim.w + 2 * d), h: Math.max(0, trim.h + 2 * d) })
  const bleed = grow(frame.bleed)
  const page = pdf ?? (ratio > bleed.w / bleed.h ? { w: bleed.w, h: bleed.w / ratio } : { w: bleed.h * ratio, h: bleed.h })
  // a page without bleed leaves the bleed empty, a bigger one sticks out of it
  return { stage: { w: Math.max(page.w, bleed.w), h: Math.max(page.h, bleed.h) }, page, bleed, trim, safe: grow(-frame.safe) }
}
