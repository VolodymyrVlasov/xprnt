/**
 * A photo of the real shirt fitted to measurements: the photo gives the look, the measurements give millimetres.
 * Marks are put on the photo once; every other size moves them and the picture follows (thin plate spline).
 * Plain TS, mm of shirt.ts: x from the axis, y from the highest point of the shoulder.
 */
import type { GarmentPhoto, MarkKey, Marks, Measurements, SidePoints } from '../types'
import type { Point } from './shirt'

/** a photo together with its scale: the width of the shirt in it is known from the table */
export interface FittedPhoto extends GarmentPhoto {
  mmPerPx: number
}

/** the marks a person puts; the right half mirrors them. The others are found from these */
export const MAIN_MARKS = ['tip', 'N', 'ob', 'S', 'K1', 'K2', 'P', 'H', 'hb'] as const satisfies readonly MarkKey[]
export type MainMark = (typeof MAIN_MARKS)[number]
export const MARK_LABEL: Record<MainMark, string> = { tip: 'Край горла', N: 'Найвища точка плеча', ob: 'Низ коміра', S: 'Шов плеча', K1: 'Манжет, верх', K2: 'Манжет, низ', P: 'Пахва', H: 'Низ, край', hb: 'Низ, середина' }

/** marks of the first photo (Sol's Legacy, 1434 × 1042 px): where to look for them on the next ones */
export const SAMPLE_PHOTO = { pxW: 1434, pxH: 1042 }
export const SAMPLE_MARKS: Marks = {
  // neck: edge at the shoulder, highest point, inner and outer edge of the collar, the back seen inside
  tip: [612.5, 11.5], N: [567, 24.5], ci: [636.5, 121.5], co: [603.5, 133], ib: [717, 144.5], ob: [717, 184], bt: [717, 44],
  // seam of the shoulder, hem of the sleeve and its stitch, the sleeve between them
  S: [302.5, 97], K1: [10.5, 166], K2: [71.5, 489], cs1: [43, 157], cs2: [107.5, 489.5], ce1: [32.5, 239.5], ce2: [48, 339.5], st: [160, 131.5], su: [200, 491],
  // seam of the sleeve, the side, the hem
  a1: [323, 206.5], a2: [330, 273], a3: [325, 377], P1: [301, 508.5], P: [291.5, 509], b1: [285, 578], b2: [286.5, 678], b3: [287.5, 828], b4: [281, 978], h1: [277.5, 996], H: [277.5, 1030], hs: [717, 993], hb: [717, 1027],
  // inside of the body
  c1: [717, 509], c2: [717, 778], c3: [510, 509], c4: [510, 778], n1: [435, 63], n2: [510, 208],
}
const KEYS = Object.keys(SAMPLE_MARKS) as MarkKey[]

const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]
const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]]
const mul = (a: Point, k: number): Point => [a[0] * k, a[1] * k]
const lerp = (a: Point, b: Point, t: number) => add(a, mul(sub(b, a), t))
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** the smoothest map that takes every point of `from` to its pair of `to` */
export function spline(from: Point[], to: Point[]): (p: Point) => Point {
  const n = from.length
  const size = n + 3
  const u = (a: Point, b: Point) => {
    const d = ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) / 1e4
    return d ? d * Math.log(d) : 0
  }
  const m = from.map((a, i) => [...from.map((b) => u(a, b)), 1, a[0] / 100, a[1] / 100, to[i][0] - a[0], to[i][1] - a[1]])
  for (let j = 0; j < 3; j++) m.push([...from.map((p) => (j ? p[j - 1] / 100 : 1)), 0, 0, 0, 0, 0])
  for (let c = 0; c < size; c++) {
    let pivot = c
    for (let i = c + 1; i < size; i++) if (Math.abs(m[i][c]) > Math.abs(m[pivot][c])) pivot = i
    ;[m[c], m[pivot]] = [m[pivot], m[c]]
    for (let i = c + 1; i < size; i++) {
      const f = m[i][c] / m[c][c]
      if (f) for (let j = c; j < size + 2; j++) m[i][j] -= f * m[c][j]
    }
  }
  const x: number[][] = []
  for (let i = size - 1; i >= 0; i--)
    x[i] = [0, 1].map((d) => {
      let s = m[i][size + d]
      for (let j = i + 1; j < size; j++) s -= m[i][j] * x[j][d]
      return s / m[i][i]
    })
  const at = (p: Point, d: 0 | 1) => {
    let s = p[d] + x[n][d] + (x[n + 1][d] * p[0]) / 100 + (x[n + 2][d] * p[1]) / 100
    for (let i = 0; i < n; i++) s += x[i][d] * u(p, from[i])
    return s
  }
  return (p) => [at(p, 0), at(p, 1)]
}

/** both halves; a point on the axis is not repeated */
const mirrored = (all: Point[]): Point[] => all.flatMap((p) => (Math.abs(p[0]) > 1 ? [p, [-p[0], p[1]] as Point] : [p]))

/** the whole set from the marks a person moved */
export function fillMarks(main: Pick<Marks, MainMark>): Marks {
  const axis = main.ob[0]
  const from = MAIN_MARKS.map((k) => sub(SAMPLE_MARKS[k], [SAMPLE_MARKS.ob[0], 0]))
  const to = MAIN_MARKS.map((k) => (k === 'ob' || k === 'hb' ? ([0, main[k][1]] as Point) : sub(main[k], [axis, 0])))
  const f = spline(mirrored(from), mirrored(to))
  const at = (k: MarkKey): Point => {
    const [x, y] = f(sub(SAMPLE_MARKS[k], [SAMPLE_MARKS.ob[0], 0]))
    return [Math.round((x + axis) * 10) / 10, Math.round(y * 10) / 10]
  }
  return Object.fromEntries(KEYS.map((k) => [k, at(k)])) as Marks
}

/** first marks of a new photo: the sample stretched to the frame of the shirt in it */
export function guessMarks(shirt: { x: number; y: number; w: number; h: number }): Marks {
  // the sample touches the frame with its sleeves, the collar and the hem
  const [x0, y0, x1, y1] = [SAMPLE_MARKS.K1[0], 6, 2 * SAMPLE_MARKS.ob[0] - SAMPLE_MARKS.K1[0], SAMPLE_MARKS.H[1]]
  const at = ([x, y]: Point): Point => [Math.round(shirt.x + ((x - x0) / (x1 - x0)) * shirt.w), Math.round(shirt.y + ((y - y0) / (y1 - y0)) * shirt.h)]
  return Object.fromEntries(KEYS.map((k) => [k, at(SAMPLE_MARKS[k])])) as Marks
}

/** the empty edge preparePhoto leaves around the shirt, pixels */
export const PHOTO_GAP = 8
/** these two lie on the middle line: moving `ob` aside moves the line itself */
export const ON_AXIS: readonly MainMark[] = ['ob', 'hb']

export const isPlaced = (p: GarmentPhoto, k: MainMark) => !p.placed || Boolean(p.placed[k])
export const placedCount = (p: GarmentPhoto) => MAIN_MARKS.filter((k) => isPlaced(p, k)).length

/** one mark in its new place; the left half stays to the left of the middle line */
export function withMark(photo: GarmentPhoto, key: MainMark, x: number, y: number): Marks {
  const { marks, pxW, pxH } = photo
  const at = [Math.round(Math.max(0, Math.min(pxW, x))), Math.round(Math.max(0, Math.min(pxH, y)))] as const
  const next = { ...marks, [key]: ON_AXIS.includes(key) ? at : ([Math.min(at[0], marks.ob[0] - 2), at[1]] as const) }
  if (key === 'hb') next.ob = [at[0], marks.ob[1]]
  return next
}
const placedMap = (p: GarmentPhoto) => p.placed ?? Object.fromEntries(MAIN_MARKS.map((k) => [k, 'hand' as const]))
/** moved or confirmed by a person */
export const placeByHand = (p: GarmentPhoto, keys: readonly MainMark[], marks = p.marks): GarmentPhoto => ({ ...p, marks, placed: { ...placedMap(p), ...Object.fromEntries(keys.map((k) => [k, 'hand' as const])) } })

/** points of a file; the ones a person has put stay where they are */
export function placeFromFile(photo: GarmentPhoto, points: SidePoints): GarmentPhoto {
  const placed = placedMap(photo)
  // the lower edge of the collar first: it sets the middle line
  const keys = (['ob', ...MAIN_MARKS.filter((k) => k !== 'ob')] as MainMark[]).filter((k) => points[k] && placed[k] !== 'hand')
  if (!keys.length) return photo
  let next = photo
  for (const k of keys) {
    const [x, y] = points[k]!
    const px = k === 'hb' ? next.marks.ob[0] : PHOTO_GAP + (x / 100) * (photo.pxW - 2 * PHOTO_GAP)
    next = { ...next, marks: withMark(next, k, px, PHOTO_GAP + (y / 100) * (photo.pxH - 2 * PHOTO_GAP)) }
  }
  return { ...next, marks: fillMarks(next.marks), placed: { ...placed, ...Object.fromEntries(keys.map((k) => [k, 'file' as const])) } }
}
/** the same points for a file */
export const pointsOf = (p: GarmentPhoto): SidePoints =>
  Object.fromEntries(MAIN_MARKS.filter((k) => isPlaced(p, k)).map((k) => [k, [p.pxW, p.pxH].map((size, i) => Math.round(((p.marks[k][i] - PHOTO_GAP) / (size - 2 * PHOTO_GAP)) * 1000) / 10) as [number, number]]))

export const fitted = (photo: GarmentPhoto, widthMm: number): FittedPhoto => ({ ...photo, mmPerPx: widthMm / (2 * (photo.marks.ob[0] - photo.marks.b1[0])) })

/** pixels of the photo → mm */
export const photoMm = (p: FittedPhoto, [x, y]: Point): Point => [(x - p.marks.ob[0]) * p.mmPerPx, (y - p.marks.N[1]) * p.mmPerPx]

type FitMeasures = Pick<Measurements, 'width' | 'length' | 'neckWidth' | 'sleeveLength' | 'sleeveWidth'>
/** what the shirt in the photo measures */
export function photoMeasures(p: FittedPhoto): FitMeasures {
  const q = (k: MarkKey) => photoMm(p, p.marks[k])
  return { width: -2 * q('b1')[0], length: q('H')[1], neckWidth: -2 * q('tip')[0], sleeveLength: distance(q('S'), q('K1')), sleeveWidth: distance(q('K1'), q('K2')) }
}

/** where every mark goes. The collar, the hems and the stitches keep their width, only the fabric between them is stretched */
export function markTargets(p: FittedPhoto, m: FitMeasures): { from: Marks; to: Marks } {
  const from = Object.fromEntries(KEYS.map((k) => [k, photoMm(p, p.marks[k])])) as Marks
  const own = photoMeasures(p)
  const to = {} as Record<MarkKey, Point>
  const wide = m.width / own.width
  const neck = (m.neckWidth - own.neckWidth) / 2
  // the table has no depth of the armhole: it follows the length and the width of the sleeve together
  const deep = 1 + 0.5 * (m.length / own.length - 1) + 0.5 * (m.sleeveWidth / own.sleeveWidth - 1)
  const collar: [MarkKey, number][] = [['tip', 1], ['N', 1], ['co', 0.75], ['ci', 0.75], ['ib', 0], ['ob', 0], ['bt', 0]]
  for (const [k, part] of collar) to[k] = [from[k][0] - neck * part, from[k][1]]

  const slope = (from.S[1] - from.N[1]) / (from.S[0] - from.N[0])
  const shoulder = from.S[0] * wide
  to.S = [shoulder, to.N[1] + slope * (shoulder - to.N[0])]
  to.n1 = add(lerp(to.N, to.S, 0.5), sub(from.n1, lerp(from.N, from.S, 0.5)))
  const pit = from.P[1] * deep
  const arm = (y: number) => to.S[1] + ((y - from.S[1]) * (pit - to.S[1])) / (from.P[1] - from.S[1])
  for (const k of ['a1', 'a2', 'a3', 'P1', 'P', 'n2'] as const) to[k] = [from[k][0] * wide, arm(from[k][1])]
  const hem = m.length - (from.H[1] - from.h1[1])
  const low = (y: number) => pit + ((y - from.P[1]) * (hem - pit)) / (from.h1[1] - from.P[1])
  for (const k of ['b1', 'b2', 'b3', 'b4', 'c1', 'c2', 'c3', 'c4'] as const) to[k] = [from[k][0] * wide, low(from[k][1])]
  for (const k of ['h1', 'H', 'hs', 'hb'] as const) to[k] = [from[k][0] * wide, from[k][1] + m.length - from.H[1]]

  to.K1 = add(to.S, mul(sub(from.K1, from.S), m.sleeveLength / own.sleeveLength))
  to.K2 = add(to.K1, mul(sub(from.K2, from.K1), m.sleeveWidth / own.sleeveWidth))
  to.cs1 = add(to.K1, sub(from.cs1, from.K1))
  to.cs2 = add(to.K2, sub(from.cs2, from.K2))
  // the same part of the way between two marks, the same distance aside
  const along = (k: MarkKey, a: MarkKey, b: MarkKey) => {
    const d = sub(from[b], from[a])
    const t = ((from[k][0] - from[a][0]) * d[0] + (from[k][1] - from[a][1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)
    to[k] = add(lerp(to[a], to[b], t), sub(from[k], lerp(from[a], from[b], t)))
  }
  along('ce1', 'K1', 'K2')
  along('ce2', 'K1', 'K2')
  along('st', 'S', 'K1')
  along('su', 'P1', 'K2')
  return { from, to }
}

export interface PhotoWarp {
  /** pixels of the photo → mm of the shirt */
  at: (px: Point) => Point
  /** the marks on the shirt, left half */
  marks: Marks
}
/** `m` null — the photo as it is */
export function photoWarp(p: FittedPhoto, m: FitMeasures | null): PhotoWarp {
  if (!m) return { at: (px) => photoMm(p, px), marks: Object.fromEntries(KEYS.map((k) => [k, photoMm(p, p.marks[k])])) as Marks }
  const { from, to } = markTargets(p, m)
  const f = spline(mirrored(KEYS.map((k) => from[k])), mirrored(KEYS.map((k) => to[k])))
  return { at: (px) => f(photoMm(p, px)), marks: to }
}

/** the table of a brand has no shoulders and no depth of the neck: both are taken from the photo */
export function fromPhoto(p: FittedPhoto, m: FitMeasures): Pick<Measurements, 'shoulder' | 'neckDepth'> {
  const { to } = markTargets(p, m)
  return { shoulder: Math.round(-2 * to.S[0]), neckDepth: Math.round(to.ob[1]) }
}

const GRID = { x: 56, y: 42 }
/** the photo as a net of triangles: positions in mm, coordinates of the picture 0–1 */
export function photoMesh(p: FittedPhoto, warp: PhotoWarp): { position: Float32Array; uv: Float32Array; index: Uint16Array } {
  const position: number[] = []
  const uv: number[] = []
  const index: number[] = []
  for (let j = 0; j <= GRID.y; j++)
    for (let i = 0; i <= GRID.x; i++) {
      const [a, b] = [i / GRID.x, j / GRID.y]
      uv.push(a, b)
      position.push(...warp.at([a * p.pxW, b * p.pxH]))
      if (i === GRID.x || j === GRID.y) continue
      const o = j * (GRID.x + 1) + i
      index.push(o, o + 1, o + GRID.x + 1, o + 1, o + GRID.x + 2, o + GRID.x + 1)
    }
  return { position: new Float32Array(position), uv: new Float32Array(uv), index: new Uint16Array(index) }
}

/** the frame of the fitted photo, mm, symmetric to the axis */
export function photoBox(warp: PhotoWarp): { x: number; y: number; w: number; h: number } {
  const q = warp.marks
  const half = 14 - Math.min(q.K1[0], q.K2[0], q.H[0], q.ce1[0])
  const top = Math.min(q.tip[1], q.N[1]) - 14
  return { x: -half, y: top, w: 2 * half, h: q.H[1] + 18 - top }
}
