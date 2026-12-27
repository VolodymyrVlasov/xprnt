/**
 * Outlines of a T-shirt from its measurements, 1 unit = 1 mm: x from the axis, y from the highest point of the
 * shoulder. The flat picture (ShirtArt) and the 3D view (mesh.ts) use the same points, so a print keeps its size.
 */
import type { ShirtShape } from '../types'

export type Point = readonly [number, number]

/** the shirt of items without a template: it looks right, but its edges say nothing about the real product */
export const STANDARD_SHIRT: ShirtShape = { width: 520, length: 720, shoulder: 460, neckWidth: 180, neckDepth: 103, sleeveLength: 210, sleeveWidth: 180, neck: 'round', fit: 'straight' }

/** width of the collar; the back neckline is the same on every shirt */
export const COLLAR = 20
const BACK_EDGE = 21
/** from the shoulder to the lower edge of the collar on the back */
export const BACK_NECK_DEPTH = BACK_EDGE + COLLAR
export const SHOULDER_SLOPE = 0.3
/** from the bottom edge to the upper line of the stitch */
export const HEM_STITCH = 23
/** the sleeve goes down from the shoulder, radians */
const SLEEVE_ANGLE = 0.6
const WAIST = 0.05
export const WAIST_HANDLE = 1.4

export interface ShirtPoints {
  /** halves of the neck, of the shoulders and of the body */
  neck: number
  shoulder: number
  half: number
  length: number
  shoulderY: number
  armY: number
  /** top and bottom corner of the hem of the right sleeve */
  sleeveTop: Point
  sleeveBottom: Point
  /** how much the waist is narrower on each side */
  waist: number
  /** half of the bottom edge */
  hem: number
}

export function shirtPoints(m: ShirtShape): ShirtPoints {
  const neck = m.neckWidth / 2
  const shoulder = m.shoulder / 2
  const shoulderY = SHOULDER_SLOPE * (shoulder - neck)
  const hem = SLEEVE_ANGLE - 0.1
  const sleeveTop: Point = [shoulder + Math.cos(SLEEVE_ANGLE) * m.sleeveLength, shoulderY + Math.sin(SLEEVE_ANGLE) * m.sleeveLength]
  return {
    neck,
    shoulder,
    half: m.width / 2,
    length: m.length,
    shoulderY,
    armY: shoulderY + 0.41 * m.width,
    sleeveTop,
    sleeveBottom: [sleeveTop[0] - Math.sin(hem) * m.sleeveWidth, sleeveTop[1] + Math.cos(hem) * m.sleeveWidth],
    waist: m.fit === 'waist' ? (m.width - (m.waist ?? m.width * (1 - 2 * WAIST))) / 2 : 0,
    hem: (m.fit === 'waist' ? (m.hem ?? m.width) : m.width) / 2,
  }
}

export const round1 = (n: number) => Math.round(n * 10) / 10
/** «12.5 40» */
export const xy = (x: number, y: number) => `${round1(x)} ${round1(y)}`

export interface Fold {
  d: string
  /** thickness, mm, and strength 0–1 */
  w: number
  o: number
}
export interface ShirtPaths {
  points: ShirtPoints
  front: string
  back: string
  /** the inside of the back seen through the neck, with its collar */
  hole: string
  innerCollar: string
  collar: string
  backCollar: string
  seams: string
  stitch: string
  folds: Fold[]
}

/** the neckline from the left edge to the right one */
function neckline(half: number, depth: number, y: number, v: boolean): string {
  if (v) return `C${xy(-half * 0.8, depth * 0.45)} ${xy(-half * 0.12, depth * 0.96)} ${xy(0, depth)}C${xy(half * 0.12, depth * 0.96)} ${xy(half * 0.8, depth * 0.45)} ${xy(half, y)}`
  const low = y + (depth - y) * 1.333
  return `C${xy(-half * 0.9, low)} ${xy(half * 0.9, low)} ${xy(half, y)}`
}

/** a point on the way from a to b, moved aside by a part of the distance */
const between = (a: Point, b: Point, t: number, aside: number): Point => [a[0] + (b[0] - a[0]) * t + aside * (b[1] - a[1]), a[1] + (b[1] - a[1]) * t - aside * (b[0] - a[0])]

/** a fold is a lens around a curve: thin at the ends */
function lens(side: 1 | -1, a: Point, b: Point, c: Point, e: Point, w: number): string {
  const l = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1
  const nx = (-(e[1] - a[1]) / l) * w * 0.8
  const ny = ((e[0] - a[0]) / l) * w * 0.8
  const q = (p: Point, k: number) => xy(side * (p[0] + nx * k), p[1] + ny * k)
  return `M${q(a, 0)}C${q(b, 1)} ${q(c, 1)} ${q(e, 0)}C${q(c, -1)} ${q(b, -1)} ${q(a, 0)}Z`
}

export function shirtPaths(m: ShirtShape): ShirtPaths {
  const points = shirtPoints(m)
  const { neck: n, shoulder: S, half: W, length: L, shoulderY, armY, sleeveTop: E1, sleeveBottom: E2, hem: B } = points
  // the curve comes to two thirds of the way to its handles
  const waist = points.waist * WAIST_HANDLE
  const v = m.neck === 'v'
  const depth = m.neckDepth

  // from the shoulder down to the middle of the hem, then the mirrored way up
  const outline = (side: 1 | -1) => {
    const q = (p: Point) => xy(side * p[0], p[1])
    const start: Point = [S + 44, shoulderY + 33]
    return {
      tip: q([S - 26, shoulderY - 8]),
      cap1: q([S + 4, shoulderY + 1]),
      cap2: q([S + 22, shoulderY + 14]),
      sleeve: q(start),
      sleeveC: q(between(start, E1, 0.55, 0.035)),
      top: q(E1),
      hemC: q(between(E1, E2, 0.5, 0.03)),
      bottom: q(E2),
      underC: q(between(E2, [W, armY], 0.7, -0.04)),
      arm: q([W, armY + 14]),
      waist1: q([W - waist, armY + 0.3 * (L - armY)]),
      waist2: q([W - waist * 0.9, armY + 0.6 * (L - armY)]),
      hem1: q([B + 1, L - 14]),
      corner: q([B + 1, L - 3]),
      hem2: q([B - 13, L - 1]),
      hemMid: q([W * 0.5, L + 5]),
    }
  }
  const r = outline(1)
  const l = outline(-1)
  const body =
    `L${r.tip}C${r.cap1} ${r.cap2} ${r.sleeve}Q${r.sleeveC} ${r.top}Q${r.hemC} ${r.bottom}Q${r.underC} ${r.arm}C${r.waist1} ${r.waist2} ${r.hem1}Q${r.corner} ${r.hem2}` +
    `C${r.hemMid} ${l.hemMid} ${l.hem2}Q${l.corner} ${l.hem1}C${l.waist2} ${l.waist1} ${l.arm}Q${l.underC} ${l.bottom}Q${l.hemC} ${l.top}Q${l.sleeveC} ${l.sleeve}C${l.cap2} ${l.cap1} ${l.tip}Z`
  const frontEdge = `M${xy(-n, 0)}${neckline(n, depth - COLLAR, 0, v)}`
  const backEdge = `M${xy(-n, 0)}${neckline(n, BACK_EDGE, 0, false)}`

  // the collar: the edge of the neck and the same line lower and wider, back to the start
  const wide = n + COLLAR
  const wideY = SHOULDER_SLOPE * COLLAR
  const ring = (edge: string, d: number, pointed: boolean) => {
    const low = wideY + (d - wideY) * 1.333
    return `${edge}L${xy(wide, wideY)}${pointed ? `C${xy(wide * 0.8, d * 0.47)} ${xy(wide * 0.12, d * 0.98)} ${xy(0, d)}C${xy(-wide * 0.12, d * 0.98)} ${xy(-wide * 0.8, d * 0.47)} ${xy(-wide, wideY)}` : `C${xy(wide * 0.9, low)} ${xy(-wide * 0.9, low)} ${xy(-wide, wideY)}`}Z`
  }

  const both = (f: (side: 1 | -1) => string) => f(1) + f(-1)
  const armSeam = (s: number) => `M${xy(s * S, shoulderY)}C${xy(s * (S - 26), shoulderY + 0.34 * (armY - shoulderY))} ${xy(s * (Math.min(S, W) - 22), armY - 0.3 * (armY - shoulderY))} ${xy(s * W, armY + 12)}`
  const sleeveHem = (s: number) => {
    const a = between(E1, [S + 44, shoulderY + 33], 0.11, 0)
    const b = between(E2, [W, armY], 0.11, 0)
    const c = between(a, b, 0.5, 0.03)
    return `M${xy(s * a[0], a[1])}Q${xy(s * c[0], c[1])} ${xy(s * b[0], b[1])}`
  }
  const bodyHem = (up: number) => `M${xy(-B, L - up)}C${xy(-B * 0.5, L - up + 5)} ${xy(B * 0.5, L - up + 5)} ${xy(B, L - up)}`

  // folds appear where the cut makes them: under the arms, on the sleeves, along the sides, above the hem
  const h = L - armY
  const pair = (w: number, o: number, a: Point, b: Point, c: Point, e: Point): Fold => ({ d: both((s) => lens(s, a, b, c, e, w)), w, o })
  const one = (side: 1 | -1, w: number, o: number, a: Point, b: Point, c: Point, e: Point): Fold => ({ d: lens(side, a, b, c, e, w), w, o })
  const folds: Fold[] = [
    pair(15, 0.8, [W - 14, armY + 6], [W - 60, armY - 8], [W * 0.62, armY - 50], [W * 0.5, armY - 78]),
    pair(17, 0.55, [W - 8, armY + 26], [W - 60, armY + 34], [W * 0.6, armY + 14], [W * 0.38, armY + 2]),
    pair(20, 0.5, [W - 4, armY + 60], [W - 30, armY + 110], [W * 0.8, armY + 150], [W * 0.66, armY + 230]),
    one(1, 24, 0.45, [W - 6, L - 40], [W * 0.8, L - 90], [W * 0.74, L - 170], [W * 0.78, L - 0.62 * h]),
    one(-1, 24, 0.45, [W - 30, L - 20], [W * 0.72, L - 100], [W * 0.76, L - 150], [W * 0.6, L - 0.55 * h]),
    one(1, 26, 0.32, [W * 0.3, L - 12], [W * 0.36, L - 60], [W * 0.26, L - 110], [W * 0.32, L - 0.42 * h]),
    one(-1, 26, 0.28, [W * 0.22, L - 12], [W * 0.12, L - 70], [W * 0.24, L - 130], [W * 0.16, L - 0.46 * h]),
    pair(13, 0.75, [W + 10, armY - 6], [S + 36, armY - 60], [S + 40, shoulderY + 90], [S + 58, shoulderY + 62]),
    pair(13, 0.5, [E2[0] - 16, E2[1] - 26], [E2[0] - 4, E2[1] - 70], [E1[0] - 90, E1[1] + 16], [E1[0] - 74, E1[1] - 14]),
    pair(15, 0.4, [S - 6, shoulderY + 16], [S - 40, shoulderY + 50], [S - 70, shoulderY + 60], [S - 104, shoulderY + 66]),
  ]

  return {
    points,
    front: frontEdge + body,
    back: backEdge + body,
    hole: `${frontEdge}C${xy(n * 0.9, BACK_EDGE * 1.333)} ${xy(-n * 0.9, BACK_EDGE * 1.333)} ${xy(-n, 0)}Z`,
    innerCollar: `${backEdge}C${xy(n * 0.8, BACK_EDGE * 1.5 + 22)} ${xy(-n * 0.8, BACK_EDGE * 1.5 + 22)} ${xy(-n, 0)}Z`,
    collar: ring(frontEdge, depth, v),
    backCollar: ring(backEdge, BACK_NECK_DEPTH, false),
    seams: both(armSeam),
    stitch: both(sleeveHem) + bodyHem(20) + bodyHem(HEM_STITCH),
    folds,
  }
}

/** 0 black – 1 white */
export function luminance(hex: string): number {
  const n = parseInt(hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1), 16)
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
}
