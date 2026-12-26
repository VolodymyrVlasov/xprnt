/** Halftone: an image → dots of different size on a turned grid; the darker the place, the larger the dot. Plain TS. */
import type { Halftone } from '../types'

export interface Pixels {
  width: number
  height: number
  /** RGBA */
  data: ArrayLike<number>
}
export interface Dot {
  /** centre, mm from the top left corner of the image */
  x: number
  y: number
  /** diameter, side of a square or thickness of a line, mm */
  d: number
  color: string
}

/** dots along a line are closer, so the line looks solid */
export const LINE_PART = 0.25

export function halftoneDots(px: Pixels, wMm: number, hMm: number, p: Halftone, minDotMm: number): Dot[] {
  const a = (p.angle * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  const along = p.shape === 'line' ? p.stepMm * LINE_PART : p.stepMm
  const reach = Math.hypot(wMm, hMm) / 2
  const nu = Math.ceil(reach / along)
  const nv = Math.ceil(reach / p.stepMm)
  const out: Dot[] = []
  for (let j = -nv; j <= nv; j++)
    for (let i = -nu; i <= nu; i++) {
      const u = i * along
      const v = j * p.stepMm
      const x = wMm / 2 + u * cos - v * sin
      const y = hMm / 2 + u * sin + v * cos
      if (x < 0 || y < 0 || x >= wMm || y >= hMm) continue
      const k = (Math.floor((y / hMm) * px.height) * px.width + Math.floor((x / wMm) * px.width)) * 4
      const [r, g, b, alpha] = [px.data[k], px.data[k + 1], px.data[k + 2], px.data[k + 3] / 255]
      const dark = (1 - (0.299 * r + 0.587 * g + 0.114 * b) / 255) * alpha
      // the covered area grows evenly with the darkness
      const d = p.shape === 'line' ? p.stepMm * dark : p.stepMm * (p.shape === 'square' ? 1 : 2 / Math.sqrt(Math.PI)) * Math.sqrt(dark)
      if (d < minDotMm) continue
      out.push({ x, y, d, color: p.color ?? `rgb(${r},${g},${b})` })
    }
  return out
}
