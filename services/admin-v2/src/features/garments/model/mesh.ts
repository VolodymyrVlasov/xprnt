/**
 * The same shirt in 3D. The body is an oval with the girth of two widths, the sleeves are tubes from the armhole to
 * a hem of two sleeve widths. Texture coordinates are millimetres of the flat drawing, so a print keeps its size.
 */
import type { ShirtShape } from '../types'
import { COLLAR, type ShirtPoints, shirtPoints } from './shirt'

type Vec3 = [number, number, number]
type Vertex = [position: Vec3, uv: [number, number]]

/** which texture a vertex takes; left and right of the person who wears the shirt */
export const PART = { front: 0, back: 1, sleeveLeft: 2, sleeveRight: 3, collar: 4 } as const

export interface ShirtMesh {
  /** mm: x to the right of the viewer, y up from the shoulder point, z to the viewer */
  position: Float32Array
  normal: Float32Array
  /** front and back — x from the axis, y from the shoulder point; sleeves — x along the arc from the top line, y so that the hem is at sleeveLength */
  uv: Float32Array
  part: Float32Array
  index: Uint16Array
  points: ShirtPoints
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]
const smooth = (t: number) => t * t * (3 - 2 * t)
const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** a quarter of a superellipse with the axes 1 and k: the point at a part of its length */
export function quarterOval(k: number, power = 2.25, steps = 160) {
  const pts: [number, number][] = []
  const len = [0]
  for (let i = 0; i <= steps; i++) {
    const t = ((i / steps) * Math.PI) / 2
    pts.push([Math.sin(t) ** (2 / power), k * Math.max(0, Math.cos(t)) ** (2 / power)])
    if (i) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  }
  const total = len[steps]
  return {
    total,
    at(part: number): [number, number] {
      const s = clamp(part, 0, 1) * total
      let i = 1
      while (i < steps && len[i] < s) i++
      const t = (s - len[i - 1]) / (len[i] - len[i - 1] || 1)
      return [mix(pts[i - 1][0], pts[i][0], t), mix(pts[i - 1][1], pts[i][1], t)]
    },
  }
}

/** depth of the body against its half width */
const FLATNESS = 0.56
const HALF_COLUMNS = 48
const NECK_COLUMNS = 20
const YOKE_ROWS = 26
const BODY_ROWS = 34
const COLLAR_ROWS = 7
const SLEEVE_ROWS = 18
const SLEEVE_DROP = 0.98
const BACK_EDGE = 21

export function shirtMesh(m: ShirtShape): ShirtMesh {
  const points = shirtPoints(m)
  const { neck: n, shoulder: S, half: W, length: L, armY, waist, hem } = points
  const position: number[] = []
  const uv: number[] = []
  const part: number[] = []
  const index: number[] = []

  const grid = (rows: Vertex[][], key: number, flip: boolean) => {
    const ids = rows.map((r) =>
      r.map(([p, t]) => {
        position.push(...p)
        uv.push(...t)
        return part.push(key) - 1
      }),
    )
    for (let j = 1; j < ids.length; j++)
      for (let i = 1; i < ids[j].length; i++) {
        const [a, b, c, d] = [ids[j - 1][i - 1], ids[j - 1][i], ids[j][i - 1], ids[j][i]]
        index.push(...(flip ? [a, b, c, b, d, c] : [a, c, b, b, c, d]))
      }
  }

  // ---- body: from the shoulder line to the armpits (yoke), then down to the hem
  const oval = quarterOval(FLATNESS)
  const halfX = W / oval.total
  const halfZ = halfX * FLATNESS
  const shoulderX = Math.min(S * 0.93, halfX * 1.02 + Math.max(0, S - W) * 0.4 + 14)
  const frontDepth = m.neckDepth - COLLAR
  const pointed = m.neck === 'v'
  const neckY = (x: number, front: boolean) => {
    const t = clamp(Math.abs(x) / n, 0, 1)
    if (!front) return BACK_EDGE * Math.sqrt(1 - t * t)
    return frontDepth * (pointed ? (1 - t) ** 0.85 : Math.sqrt(1 - t ** 2.4))
  }
  // columns −1…1 of the half width: they pass exactly through both ends of the neck
  const columns = Array.from({ length: 2 * HALF_COLUMNS + 1 }, (_, i) => {
    const q = i - HALF_COLUMNS
    const b = Math.abs(q)
    const u = b <= NECK_COLUMNS ? (n / S) * Math.sin(((b / NECK_COLUMNS) * Math.PI) / 2) : mix(n / S, 1, ((b - NECK_COLUMNS) / (HALF_COLUMNS - NECK_COLUMNS)) ** 1.15)
    return Math.sign(q) * u
  })
  const neckEdge: Record<'front' | 'back', Vec3[]> = { front: [], back: [] }
  const armholes: Record<1 | -1, Record<'front' | 'back', Vec3[]>> = { 1: { front: [], back: [] }, [-1]: { front: [], back: [] } }

  for (const face of ['front', 'back'] as const) {
    const front = face === 'front'
    const toViewer = front ? 1 : -1
    const rows: Vertex[][] = []
    for (let j = 0; j <= YOKE_ROWS + BODY_ROWS; j++) {
      const row = columns.map((u): Vertex => {
        const au = Math.abs(u)
        const side = u < 0 ? -1 : 1
        const [ox, oz] = oval.at(au)
        if (j <= YOKE_ROWS) {
          const t = j / YOKE_ROWS
          const x0 = u * S
          const top = Math.abs(x0) < n ? neckY(x0, front) : 0.3 * (Math.abs(x0) - n)
          const flatX = u * (mix(S, W, smooth(t)) - 22 * Math.sin(Math.PI * t) * au)
          const flatY = mix(top, armY, t)
          // the depth follows from the point of the drawing only: 0 on the shoulder line (continued above the neck), full under the arm
          const line = Math.abs(x0) < n ? (0.15 * (x0 * x0 - n * n)) / n : 0.3 * (Math.abs(x0) - n)
          const down = clamp((flatY - line) / (armY - line), 0, 1)
          const openArm = Math.sin(Math.PI * down) ** 0.8 * halfZ * 0.56 * au ** 6
          const z = (halfZ * oz * Math.sin((down * Math.PI) / 2) ** 0.85) / FLATNESS + openArm
          return [[mix(u * mix(S, shoulderX, au * au), side * halfX * ox, smooth(down)), -flatY, z * toViewer], [flatX, flatY]]
        }
        const t = (j - YOKE_ROWS) / BODY_ROWS
        const narrow = 1 - (waist / W) * Math.sin(Math.PI * clamp(t * 1.1, 0, 1)) + (hem / W - 1) * smooth(t)
        const wave = 1 + 0.035 * Math.sin(u * 9 + (front ? 0.6 : 2.4)) * smooth(t)
        const flatY = mix(armY, L, t)
        return [[side * halfX * ox * narrow, -(flatY + 5 * smooth(t) * Math.cos(u * 5)), (halfZ * oz * narrow * wave * toViewer) / FLATNESS], [u * W * narrow, flatY]]
      })
      if (j <= YOKE_ROWS) {
        armholes[-1][face].push(row[0][0])
        armholes[1][face].push(row[row.length - 1][0])
      }
      if (!j) neckEdge[face] = row.filter((_, i) => Math.abs(columns[i] * S) <= n + 0.01).map((v) => v[0])
      rows.push(row)
    }
    grid(rows, PART[face], !front)
  }

  // ---- collar: a band along the neck, a little narrower and higher than its edge
  const neck = [...neckEdge.front, ...[...neckEdge.back].reverse().slice(1, -1)]
  const around = neck.length
  // the shoulder seam must not break the band
  let calm = neck
  for (let k = 0; k < (pointed ? 2 : 8); k++) calm = calm.map((p, i) => mix3(p, mix3(calm[(i + 1) % around], calm[(i + around - 1) % around], 0.5), 0.5))
  const band: Vertex[][] = []
  for (let j = 0; j <= COLLAR_ROWS; j++) {
    const t = j / COLLAR_ROWS
    const bulge = Math.sin(Math.PI * t) * 3.4
    band.push(
      [...neck, neck[0]].map((edge, i): Vertex => {
        const p = mix3(edge, calm[i % around], Math.min(1, t * 2.2))
        const l = Math.hypot(p[0], p[2]) || 1
        const aside = Math.abs(p[0]) / l
        const r = 1 - (t * (12 + 4 * aside) - bulge - 2.5 * (1 - t)) / l
        return [[p[0] * r, p[1] + t * (pointed ? 17 : 19) * (1 - 0.35 * aside ** 8) - 2.5, p[2] * r], [i * 9, t * COLLAR]]
      }),
    )
  }
  grid(band, PART.collar, true)

  // ---- sleeves: from the armhole to the circle of the hem
  for (const side of [1, -1] as const) {
    const hole = armholes[side]
    const loop = [...hole.front, ...[...hole.back].reverse().slice(1)]
    const count = loop.length - 1
    const along: Vec3 = [Math.cos(SLEEVE_DROP) * side, -Math.sin(SLEEVE_DROP), 0]
    const up: Vec3 = [Math.sin(SLEEVE_DROP) * side, Math.cos(SLEEVE_DROP), 0]
    const reach = m.sleeveLength * 0.98
    const radius = m.sleeveWidth / Math.PI
    const [ry, rz] = [radius * 1.12, radius * 0.86]
    const centre = [loop[0][0] + along[0] * reach - up[0] * ry, loop[0][1] + along[1] * reach - up[1] * ry]
    const rows: Vertex[][] = []
    for (let j = 0; j <= SLEEVE_ROWS; j++) {
      const t = j / SLEEVE_ROWS
      const bulge = Math.sin(Math.PI * t)
      const row = loop.map((p, i): Vertex => {
        const a = (i / count) * Math.PI * 2
        const q = mix3(p, [centre[0] + up[0] * ry * Math.cos(a), centre[1] + up[1] * ry * Math.cos(a), rz * Math.sin(a)], t)
        const wrinkle = 2.2 * Math.sin(t * 15 + Math.cos(a) * 2.2) * bulge
        const round = Math.max(0, Math.cos(a)) ** 2 * 13 * bulge + wrinkle
        return [[q[0] + up[0] * round, q[1] + up[1] * round, q[2] + Math.sin(a) * (6 * bulge + wrinkle)], [0, 0]]
      })
      // across the sleeve: the real length from the top line, front half plus, back half minus
      const middle = count >> 1
      for (let i = 1; i <= middle; i++) row[i][1][0] = row[i - 1][1][0] + distance(row[i][0], row[i - 1][0])
      let back = 0
      for (let i = count - 1; i > middle; i--) {
        back -= distance(row[i][0], row[i + 1][0])
        row[i][1][0] = back
      }
      rows.push(row)
    }
    // along the sleeve: the distance from the hem, the offset of a print is counted from it
    for (let i = 0; i <= count; i++) {
      rows[SLEEVE_ROWS][i][1][1] = m.sleeveLength
      for (let j = SLEEVE_ROWS; j > 0; j--) rows[j - 1][i][1][1] = rows[j][i][1][1] - distance(rows[j][i][0], rows[j - 1][i][0])
    }
    // to the right of the viewer is the left sleeve of the person
    grid(rows, side > 0 ? PART.sleeveLeft : PART.sleeveRight, side > 0)
  }

  const positions = new Float32Array(position)
  return { position: positions, normal: normals(positions, index, part), uv: new Float32Array(uv), part: new Float32Array(part), index: new Uint16Array(index), points }
}

/** smooth normals; front and back share them along the sides, other parts keep a visible seam */
function normals(position: Float32Array, index: number[], part: number[]): Float32Array {
  const out = new Float32Array(position.length)
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3]
    const u = [0, 1, 2].map((k) => position[b + k] - position[a + k])
    const v = [0, 1, 2].map((k) => position[c + k] - position[a + k])
    const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) out[i + k] += x[k]
  }
  const same = new Map<string, Vec3>()
  const keys = part.map((p, i) => `${p === PART.back ? PART.front : p}|${[0, 1, 2].map((k) => Math.round(position[i * 3 + k] * 4)).join()}`)
  keys.forEach((key, i) => {
    const s = same.get(key) ?? [0, 0, 0]
    for (let k = 0; k < 3; k++) s[k] += out[i * 3 + k]
    same.set(key, s)
  })
  keys.forEach((key, i) => {
    const s = same.get(key)!
    const l = Math.hypot(...s) || 1
    for (let k = 0; k < 3; k++) out[i * 3 + k] = s[k] / l
  })
  return out
}
