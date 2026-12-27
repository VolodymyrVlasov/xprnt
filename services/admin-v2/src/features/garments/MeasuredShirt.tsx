/** The flat shirt with its measurements; the one being typed is blue. */
import { BACK_NECK_DEPTH, round1, shirtPoints, xy } from './model/shirt'
import { ShirtArt } from './ShirtArt'
import type { MeasureKey, ShirtShape, ShirtSide } from './types'

const TICK = 8
const across = (a: number, b: number, y: number) => `M${xy(a, y)}H${round1(b)}M${xy(a, y - TICK)}v${2 * TICK}M${xy(b, y - TICK)}v${2 * TICK}`
const down = (a: number, b: number, x: number) => `M${xy(x, a)}V${round1(b)}M${xy(x - TICK, a)}h${2 * TICK}M${xy(x - TICK, b)}h${2 * TICK}`

/** line and the middle of the number */
function lines(m: ShirtShape, back: boolean): Record<MeasureKey, { d: string; x: number; y: number; value: number }> {
  const p = shirtPoints(m)
  const waistY = p.armY + (m.length - p.armY) * 0.42
  const chestY = p.shoulderY + 118
  const depth = back ? BACK_NECK_DEPTH : m.neckDepth
  // beside the top line of the right sleeve and the hem of the left one
  const angle = Math.atan2(p.sleeveTop[1] - p.shoulderY, p.sleeveTop[0] - p.shoulder)
  const [ox, oy] = [Math.sin(angle) * 26, -Math.cos(angle) * 26]
  const [a, b] = [[p.shoulder + ox, p.shoulderY + oy], [p.sleeveTop[0] + ox, p.sleeveTop[1] + oy]]
  const [c, e] = [p.sleeveTop, p.sleeveBottom].map(([x, y]) => [-x - 22, y + 14])
  return {
    width: { d: across(-p.half, p.half, waistY), x: -p.half * 0.2, y: waistY, value: m.width },
    length: { d: down(0, m.length, p.half * 0.62), x: p.half * 0.62, y: m.length * 0.76, value: m.length },
    shoulder: { d: across(-p.shoulder, p.shoulder, chestY), x: -p.shoulder * 0.45, y: chestY, value: m.shoulder },
    neckWidth: { d: across(-p.neck, p.neck, -22), x: 0, y: -22, value: m.neckWidth },
    neckDepth: { d: down(0, depth, 0), x: 0, y: depth + 24, value: depth },
    sleeveLength: { d: `M${xy(a[0], a[1])}L${xy(b[0], b[1])}`, x: (a[0] + b[0]) / 2 + 16, y: (a[1] + b[1]) / 2 - 14, value: m.sleeveLength },
    sleeveWidth: { d: `M${xy(c[0], c[1])}L${xy(e[0], e[1])}`, x: (c[0] + e[0]) / 2 - 24, y: (c[1] + e[1]) / 2 + 16, value: m.sleeveWidth },
  }
}

export function MeasuredShirt({ shape, side, hex, active, className }: { shape: ShirtShape; side: ShirtSide; hex: string; active: MeasureKey | null; className?: string }) {
  const { sleeveTop } = shirtPoints(shape)
  const w = Math.max(940, (sleeveTop[0] + 70) * 2)
  const h = Math.max(800, shape.length + 90)
  const all = Object.entries(lines(shape, side === 'back')) as [MeasureKey, { d: string; x: number; y: number; value: number }][]
  // the active line is above the others
  all.sort(([a], [b]) => Number(a === active) - Number(b === active))
  return (
    <svg viewBox={`${round1(-w / 2)} -52 ${round1(w)} ${round1(h)}`} role="img" aria-label={side === 'back' ? 'Спина за мірками' : 'Перед за мірками'} className={className}>
      <ShirtArt shape={shape} side={side} hex={hex} />
      {all.map(([key, l]) => {
        const on = key === active
        return (
          <g key={key} data-measure={key} data-active={on || undefined}>
            <path d={l.d} fill="none" stroke={on ? 'var(--primary)' : '#71717a'} strokeWidth={on ? 3 : 1.6} />
            <rect x={round1(l.x - 29)} y={round1(l.y - 14)} width={58} height={28} rx={4} fill="#fff" fillOpacity={0.88} />
            <text x={round1(l.x)} y={round1(l.y + 7)} textAnchor="middle" fontSize={21} fontWeight={on ? 600 : 500} fill={on ? 'var(--primary)' : '#3f3f46'} className="num">
              {l.value}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
