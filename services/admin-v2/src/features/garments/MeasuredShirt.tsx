/** The flat shirt with its measurements; the one being typed is blue. */
import { useMemo } from 'react'

import { inset, seamOutline, shirtExtent } from './model/outline'
import { photoWarp } from './model/photo'
import { BACK_NECK_DEPTH, type Point, round1, shirtPoints, xy } from './model/shirt'
import type { ColumnKey, GarmentShape } from './model/template'
import { ShirtView } from './ShirtView'
import type { Marks, ShirtShape, ShirtSide } from './types'

const TICK = 8
/** his rule: a print is not nearer to a seam or a fold */
const FIELD_GAP_MM = 10
const across = (a: number, b: number, y: number) => `M${xy(a, y)}H${round1(b)}M${xy(a, y - TICK)}v${2 * TICK}M${xy(b, y - TICK)}v${2 * TICK}`
const down = (a: number, b: number, x: number) => `M${xy(x, a)}V${round1(b)}M${xy(x - TICK, a)}h${2 * TICK}M${xy(x - TICK, b)}h${2 * TICK}`

/** line, the middle of the number, the number */
interface Line {
  d: string
  x: number
  y: number
  value: number
}
type Lines = Partial<Record<ColumnKey, Line>>

function drawnLines(m: ShirtShape, back: boolean): Lines {
  const p = shirtPoints(m)
  const waistY = p.armY + (m.length - p.armY) * 0.42
  const chestY = p.shoulderY + 118
  const depth = back ? BACK_NECK_DEPTH : m.neckDepth
  // beside the top line of the right sleeve and the hem of the left one
  const angle = Math.atan2(p.sleeveTop[1] - p.shoulderY, p.sleeveTop[0] - p.shoulder)
  const [ox, oy] = [Math.sin(angle) * 26, -Math.cos(angle) * 26]
  const [a, b] = [[p.shoulder + ox, p.shoulderY + oy], [p.sleeveTop[0] + ox, p.sleeveTop[1] + oy]]
  const [c, e] = [p.sleeveTop, p.sleeveBottom].map(([x, y]) => [-x - 22, y + 14])
  const fitted = m.waist !== undefined && m.hem !== undefined
  const widthY = fitted ? p.armY + 22 : waistY
  return {
    width: { d: across(-p.half, p.half, widthY), x: -p.half * 0.2, y: widthY, value: m.width },
    ...(fitted
      ? {
          waist: { d: across(p.waist - p.half, p.half - p.waist, waistY), x: -p.half * 0.2, y: waistY, value: m.waist! },
          hem: { d: across(-p.hem, p.hem, m.length + 24), x: -p.half * 0.2, y: m.length + 24, value: m.hem! },
        }
      : {}),
    length: { d: down(0, m.length, p.half * 0.62), x: p.half * 0.62, y: m.length * 0.76, value: m.length },
    shoulder: { d: across(-p.shoulder, p.shoulder, chestY), x: -p.shoulder * 0.45, y: chestY, value: m.shoulder },
    neckWidth: { d: across(-p.neck, p.neck, -22), x: 0, y: -22, value: m.neckWidth },
    neckDepth: { d: down(0, depth, 0), x: 0, y: depth + 24, value: depth },
    sleeveLength: { d: `M${xy(a[0], a[1])}L${xy(b[0], b[1])}`, x: (a[0] + b[0]) / 2 + 16, y: (a[1] + b[1]) / 2 - 14, value: m.sleeveLength },
    sleeveWidth: { d: `M${xy(c[0], c[1])}L${xy(e[0], e[1])}`, x: (c[0] + e[0]) / 2 - 24, y: (c[1] + e[1]) / 2 + 16, value: m.sleeveWidth },
  }
}

/** the same lines on a photo: the numbers are measured between its marks */
function photoLines(q: Marks): Lines {
  const beside = (a: Point, b: Point, mm: number): Line => {
    const value = Math.hypot(b[0] - a[0], b[1] - a[1])
    const [nx, ny] = [((b[1] - a[1]) / value) * mm, (-(b[0] - a[0]) / value) * mm]
    return { d: `M${xy(a[0] + nx, a[1] + ny)}L${xy(b[0] + nx, b[1] + ny)}`, x: (a[0] + b[0]) / 2 + nx * 1.3, y: (a[1] + b[1]) / 2 + ny * 1.3, value }
  }
  const half = -q.b1[0]
  const neck = -q.tip[0]
  const widthY = q.b1[1] + 90
  const neckY = q.tip[1] - 26
  return {
    width: { d: across(-half, half, widthY), x: -half * 0.2, y: widthY, value: 2 * half },
    length: { d: down(0, q.H[1], half * 0.74), x: half * 0.74, y: q.H[1] * 0.8, value: q.H[1] },
    neckWidth: { d: across(-neck, neck, neckY), x: 0, y: neckY, value: 2 * neck },
    sleeveLength: beside(q.S, q.K1, -26),
    sleeveWidth: beside(q.K1, q.K2, -26),
  }
}

interface Props {
  garment: GarmentShape
  side: ShirtSide
  hex: string
  active: ColumnKey | null
  /** the photo is not fitted */
  raw?: boolean
  dims?: boolean
  field?: boolean
  className?: string
}
export function MeasuredShirt({ garment, side, hex, active, raw = false, dims = true, field = false, className }: Props) {
  const { shape } = garment
  const photo = garment.photos?.[side]
  const { box, lines, area } = useMemo(() => {
    const e = shirtExtent(garment)
    const w = Math.max(940, (e.half + 70) * 2)
    const h = Math.max(800, e.bottom + 90)
    return {
      box: `${round1(-w / 2)} -58 ${round1(w)} ${round1(h)}`,
      lines: photo ? photoLines(photoWarp(photo, raw ? null : shape).marks) : drawnLines(shape, side === 'back'),
      area: inset(seamOutline(garment, side), FIELD_GAP_MM).map(([x, y]) => xy(x, y)).join('L'),
    }
  }, [garment, shape, photo, raw, side])
  // the active line is above the others
  const all = (Object.entries(lines) as [ColumnKey, Line][]).sort(([a], [b]) => Number(a === active) - Number(b === active))
  return (
    <svg viewBox={box} role="img" aria-label={side === 'back' ? 'Спина за мірками' : 'Перед за мірками'} className={className}>
      <ShirtView garment={garment} side={side} hex={hex} raw={raw} />
      {field && !raw && <path data-field d={`M${area}Z`} fill="var(--primary)" fillOpacity={0.1} stroke="var(--primary)" strokeWidth={2} strokeDasharray="9 6" />}
      {dims &&
        all.map(([key, l]) => {
          const on = key === active
          return (
            <g key={key} data-measure={key} data-active={on || undefined}>
              <path d={l.d} fill="none" stroke={on ? 'var(--primary)' : '#71717a'} strokeWidth={on ? 3 : 1.6} />
              <rect x={round1(l.x - 29)} y={round1(l.y - 14)} width={58} height={28} rx={4} fill="#fff" fillOpacity={0.88} />
              <text x={round1(l.x)} y={round1(l.y + 7)} textAnchor="middle" fontSize={21} fontWeight={on ? 600 : 500} fill={on ? 'var(--primary)' : '#3f3f46'} className="num">
                {Math.round(l.value)}
              </text>
            </g>
          )
        })}
    </svg>
  )
}
