/**
 * Where the sewn parts of a shirt end: the collar, the seams of the shoulders and of the sleeves, the folds of the
 * sides, the stitch of the hem. A print keeps its distance from this line. Plain TS, mm of shirt.ts: x from the axis,
 * y from the highest point of the shoulder.
 */
import type { MarkKey, ShirtSide } from '../types'
import { photoBox, photoWarp } from './photo'
import { BACK_NECK_DEPTH, COLLAR, HEM_STITCH, type Point, shirtPoints, SHOULDER_SLOPE, WAIST_HANDLE } from './shirt'
import type { GarmentShape } from './template'

const STEPS = 16
type Curve = readonly [Point, Point, Point, Point]
/** points of a cubic curve without its start */
const bend = ([a, b, c, d]: Curve): Point[] =>
  Array.from({ length: STEPS }, (_, i): Point => {
    const t = (i + 1) / STEPS
    const u = 1 - t
    const at = (k: 0 | 1) => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k]
    return [at(0), at(1)]
  })

/** the marks of a photo along the same line, cut at its corners */
const PHOTO_LINE: MarkKey[][] = [
  ['ob', 'co', 'N'],
  ['N', 'n1', 'S'],
  ['S', 'a1', 'a2', 'a3', 'P1', 'b1', 'b2', 'b3', 'b4', 'h1'],
  ['h1', 'hs'],
]
/** a smooth line through the marks of every part */
const smooth = (parts: Point[][]): Point[] =>
  parts.flatMap((all, n) => {
    const line = all.slice(1).flatMap((b, i) => {
      const a = all[i]
      // the collar meets the axis at a right angle
      const before = all[i - 1] ?? (n === 0 ? ([-all[1][0], all[1][1]] as Point) : a)
      const after = all[i + 2] ?? b
      const handle = (p: Point, q: Point, r: Point, k: number): Point => [p[0] + ((r[0] - q[0]) * k) / 6, p[1] + ((r[1] - q[1]) * k) / 6]
      return bend([a, handle(a, before, b, 1), handle(b, a, after, -1), b])
    })
    return n ? line : [all[0], ...line]
  })

/** the closed line of a side, from the middle of the neck around the right half and back; nothing is subtracted for the print */
export function seamOutline({ shape: m, photos }: Pick<GarmentShape, 'shape' | 'photos'>, side: ShirtSide): Point[] {
  const photo = photos?.[side]
  if (photo) {
    const { marks } = photoWarp(photo, m)
    const half = smooth(PHOTO_LINE.map((part) => part.map((k): Point => [Math.abs(marks[k][0]), marks[k][1]])))
    return [...half, ...half.slice(1).reverse().map(([x, y]): Point => [-x, y])]
  }
  const p = shirtPoints(m)
  const { neck, shoulder: S, half: W, shoulderY, armY, hem } = p
  const waist = p.waist * WAIST_HANDLE
  const wide = neck + COLLAR
  const wideY = SHOULDER_SLOPE * COLLAR
  const depth = side === 'back' ? BACK_NECK_DEPTH : m.neckDepth
  // the same curves as in shirtPaths: the ring of the collar, armSeam, the side of the body
  const low = wideY + (depth - wideY) * 1.333
  const collar: Point[] =
    side === 'front' && m.neck === 'v'
      ? bend([[0, depth], [wide * 0.12, depth * 0.98], [wide * 0.8, depth * 0.47], [wide, wideY]])
      : bend([[-wide, wideY], [-wide * 0.9, low], [wide * 0.9, low], [wide, wideY]]).filter(([x]) => x > 0.5)
  const drop = armY - shoulderY
  const armhole = bend([[S, shoulderY], [S - 26, shoulderY + 0.34 * drop], [Math.min(S, W) - 22, armY - 0.3 * drop], [W, armY + 12]])
  const h = m.length - armY
  const sideFold = bend([[W, armY + 14], [W - waist, armY + 0.3 * h], [W - waist * 0.9, armY + 0.6 * h], [hem, m.length - HEM_STITCH]])
  const right: Point[] = [...collar, [S, shoulderY], ...armhole, ...sideFold]
  return [[0, depth], ...right, ...[...right].reverse().map(([x, y]): Point => [-x, y])]
}

/** how much place the shirt takes, mm: to the end of a sleeve, the top and the bottom; with a photo — all its sides together */
export function shirtExtent({ shape, photos }: Pick<GarmentShape, 'shape' | 'photos'>): { half: number; top: number; bottom: number } {
  const boxes = Object.values(photos ?? {}).map((p) => photoBox(photoWarp(p, shape)))
  return { half: Math.max(shirtPoints(shape).sleeveTop[0], ...boxes.map((b) => b.w / 2)), top: Math.min(0, ...boxes.map((b) => b.y)), bottom: Math.max(shape.length, ...boxes.map((b) => b.y + b.h)) }
}
/** the frame of a small picture */
export function thumbView(garment: Pick<GarmentShape, 'shape' | 'photos'>): string {
  const { half, top, bottom } = shirtExtent(garment)
  const w = Math.round(Math.max(2 * half, (bottom - top) * 1.16) * 1.04)
  return `${-w / 2} ${Math.round((top + bottom - w / 1.16) / 2)} ${w} ${Math.round(w / 1.16)}`
}

const EPS = 0.05
const toSegment = (p: Point, a: Point, b: Point) => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}
const edges = (line: Point[]) => line.map((a, i) => [a, line[(i + 1) % line.length]] as const)

/** the same line `mm` further inside; the points must go clockwise on the screen, as in seamOutline */
export function inset(line: Point[], mm: number): Point[] {
  const all = edges(line).filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.01)
  const moved = all.map(([a, b]) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1])
    const d: Point = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
    return { from: [a[0] - d[1] * mm, a[1] + d[0] * mm] as Point, d }
  })
  const out = moved.map((e, i): Point => {
    const before = moved[(i + moved.length - 1) % moved.length]
    const cross = before.d[0] * e.d[1] - before.d[1] * e.d[0]
    if (Math.abs(cross) < 1e-4) return e.from
    const t = ((e.from[0] - before.from[0]) * e.d[1] - (e.from[1] - before.from[1]) * e.d[0]) / cross
    return [before.from[0] + before.d[0] * t, before.from[1] + before.d[1] * t]
  })
  // beside a corner the moved line crosses itself: such points are too near to another edge
  return out.filter((p) => pointIn(p, line) && all.every(([a, b]) => toSegment(p, a, b) > mm - EPS))
}

function pointIn([x, y]: Point, field: Point[]): boolean {
  let inside = false
  for (const [a, b] of edges(field)) if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) inside = !inside
  return inside
}
const turn = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const cross = (a: Point, b: Point, c: Point, d: Point) => turn(a, b, c) > 0 !== turn(a, b, d) > 0 && turn(c, d, a) > 0 !== turn(c, d, b) > 0

/** all corners of a print are in the field and no edge goes over the neck between them; touching the line is allowed */
export function insideField(corners: Point[], field: Point[]): boolean {
  const mid: Point = [corners.reduce((s, p) => s + p[0], 0) / corners.length, corners.reduce((s, p) => s + p[1], 0) / corners.length]
  const near = corners.map((p): Point => {
    const l = Math.hypot(p[0] - mid[0], p[1] - mid[1]) || 1
    return [p[0] - ((p[0] - mid[0]) / l) * 2 * EPS, p[1] - ((p[1] - mid[1]) / l) * 2 * EPS]
  })
  return near.every((p) => pointIn(p, field)) && edges(near).every(([a, b]) => edges(field).every(([c, d]) => !cross(a, b, c, d)))
}
