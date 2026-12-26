/** Schemes of the calculator: the sheet with the items (admin) and the product itself (site). */
import { formatInt, plural } from '@/lib/format'

import { type LegendMark, type ProductSchemeModel, type Rect, springZone } from '../model/scheme'
import type { SheetPlan } from '../types'

const CUT_LINE = '#d6187f'

const ITEM = { fill: 'color-mix(in oklab, var(--primary) 12%, var(--card))', stroke: 'var(--primary)', vectorEffect: 'non-scaling-stroke' } as const

/** the sheet is centred: the gaps and the bleed of the outer items lie on the margins */
export function SheetPlanScheme({ plan, width, maxHeight }: { plan: SheetPlan; width: number; maxHeight: number }) {
  const { sheetW, sheetH, cols, rows, itemW, itemH, bleed, gap, grid } = plan
  const stepX = grid ? itemW : itemW + 2 * bleed + gap
  const stepY = grid ? itemH : itemH + 2 * bleed + gap
  const usedW = grid ? cols * itemW : cols * stepX - gap
  const usedH = grid ? rows * itemH : rows * stepY - gap
  const x0 = (sheetW - usedW) / 2 + (grid ? 0 : bleed)
  const y0 = (sheetH - usedH) / 2 + (grid ? 0 : bleed)
  const w = Math.min(width, (maxHeight * sheetW) / sheetH)
  const cells = Array.from({ length: Math.min(cols * rows, 600) }, (_, i) => ({ x: x0 + (i % cols) * stepX, y: y0 + Math.floor(i / cols) * stepY }))
  // the backing contour is 1 mm away: the sticker is drawn smaller so that both lines are seen
  const inset = plan.backing ? Math.min(5, itemW * 0.12, itemH * 0.12) - plan.backing : 0
  return (
    <svg viewBox={`0 0 ${sheetW} ${sheetH}`} width={w} role="img" aria-label={`${plan.title ? `${plan.title}: ` : ''}аркуш ${formatInt(sheetW)} на ${formatInt(sheetH)} мм, ${plan.perSheet} на аркуші`} className="block h-auto max-w-full flex-none overflow-visible">
      <rect x={0.5} y={0.5} width={sheetW - 1} height={sheetH - 1} fill="var(--card)" stroke="var(--input)" vectorEffect="non-scaling-stroke" />
      {grid ? (
        <>
          <rect x={x0} y={y0} width={usedW} height={usedH} fill={ITEM.fill} />
          <path
            fill="none"
            stroke="var(--primary)"
            vectorEffect="non-scaling-stroke"
            d={cols * rows ? [...Array.from({ length: cols + 1 }, (_, i) => `M${x0 + i * itemW} ${y0 - 5}V${y0 + usedH + 5}`), ...Array.from({ length: rows + 1 }, (_, i) => `M${x0 - 5} ${y0 + i * itemH}H${x0 + usedW + 5}`)].join('') : ''}
          />
        </>
      ) : (
        cells.map((c, i) => (
          <g key={i}>
            {plan.backing > 0 && (plan.shape === 'round' ? <circle cx={c.x + itemW / 2} cy={c.y + itemH / 2} r={itemW / 2 + plan.backing} fill="none" stroke={CUT_LINE} vectorEffect="non-scaling-stroke" /> : <rect x={c.x - plan.backing} y={c.y - plan.backing} width={itemW + 2 * plan.backing} height={itemH + 2 * plan.backing} rx={plan.radius ? plan.radius + plan.backing : 0} fill="none" stroke={CUT_LINE} vectorEffect="non-scaling-stroke" />)}
            {plan.shape === 'round' ? <circle cx={c.x + itemW / 2} cy={c.y + itemH / 2} r={itemW / 2 - inset} {...ITEM} /> : <rect x={c.x + inset} y={c.y + inset} width={itemW - 2 * inset} height={itemH - 2 * inset} rx={Math.max(0, plan.radius - inset)} {...ITEM} />}
            {plan.fold && <path d={plan.fold === 'v' ? `M${c.x + itemW / 2} ${c.y}v${itemH}` : `M${c.x} ${c.y + itemH / 2}h${itemW}`} stroke="var(--primary)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
          </g>
        ))
      )}
    </svg>
  )
}

/** «8 шт / аркуш», «2 × 4 · 7 аркушів» */
export function PlanCaption({ plan }: { plan: SheetPlan }) {
  return (
    <>
      <b className="num font-semibold">{plan.perSheet} шт / аркуш</b>
      <span className="num text-xs text-muted-foreground">
        {plan.cols} × {plan.rows}
        {plan.sheets > 0 && ` · ${formatInt(plan.sheets)} ${plural(plan.sheets, ['аркуш', 'аркуші', 'аркушів'])}`}
      </span>
    </>
  )
}

// ---------------------------------------------------------------- the product (site)

const STYLE: Record<Exclude<LegendMark, 'staple'>, React.SVGProps<SVGPathElement>> = {
  bleed: { fill: 'color-mix(in oklab, var(--destructive) 22%, var(--card))' },
  trim: { fill: 'var(--card)', stroke: 'var(--foreground)', strokeWidth: 1 },
  safe: { fill: 'color-mix(in oklab, var(--primary) 7%, var(--card))', stroke: 'var(--success)', strokeWidth: 1, strokeDasharray: '4 3' },
  backing: { fill: 'none', stroke: CUT_LINE, strokeWidth: 1 },
  fold: { fill: 'none', stroke: 'var(--primary)', strokeWidth: 1.5, strokeDasharray: '6 4' },
  hole: { fill: 'var(--card)', stroke: 'var(--foreground)', strokeWidth: 1 },
  kiss: { fill: 'color-mix(in oklab, var(--primary) 14%, var(--card))', stroke: CUT_LINE, strokeWidth: 1.25 },
  zone: { fill: 'oklch(0.93 0.09 95)' },
}
const STAPLE = { fill: 'none', stroke: 'var(--foreground)', strokeWidth: 3, strokeLinecap: 'round' } as const

const isMark = (m: LegendMark): m is keyof typeof STYLE => m !== 'staple'

/** a rectangle whose top or bottom corners may stay sharp */
function outline(b: Rect, corners?: ProductSchemeModel['corners'], inset = 0): string {
  const r = Math.min(corners ? Math.max(0, corners.r - inset) : b.r, b.w / 2, b.h / 2)
  const top = !corners || corners.top ? r : 0
  const bottom = !corners || corners.bottom ? r : 0
  return `M${b.x + top} ${b.y}H${b.x + b.w - top}A${top} ${top} 0 0 1 ${b.x + b.w} ${b.y + top}V${b.y + b.h - bottom}A${bottom} ${bottom} 0 0 1 ${b.x + b.w - bottom} ${b.y + b.h}H${b.x + bottom}A${bottom} ${bottom} 0 0 1 ${b.x} ${b.y + b.h - bottom}V${b.y + top}A${top} ${top} 0 0 1 ${b.x + top} ${b.y}Z`
}

export function ProductScheme({ m }: { m: ProductSchemeModel }) {
  const first = m.pages[0]
  const inset = first.safe.x - first.trim.x
  return (
    <figure className="m-0 flex flex-col items-center gap-2.5 pt-2">
      <svg viewBox={`0 0 ${m.width} ${m.height}`} width={m.width} role="img" aria-label={`Схема: ${m.legend.map((l) => `${l.name.toLowerCase()} ${l.value}`).join(', ')}`} className="block h-auto max-w-full overflow-visible">
        {m.round ? (
          <>
            <circle cx={m.width / 2} cy={m.height / 2} r={m.width / 2} {...(STYLE.bleed as object)} />
            <circle cx={m.width / 2} cy={m.height / 2} r={first.trim.w / 2} {...(STYLE.trim as object)} />
            {m.backing && <circle cx={m.width / 2} cy={m.height / 2} r={m.backing.w / 2} {...(STYLE.backing as object)} />}
            <circle cx={m.width / 2} cy={m.height / 2} r={first.safe.w / 2} {...(STYLE.safe as object)} />
          </>
        ) : m.kind === 'staple' ? (
          <>
            <path d={outline(first.bleed)} {...STYLE.bleed} />
            <path d={outline({ ...first.trim, w: 2 * first.trim.w })} {...STYLE.trim} />
            {m.pages.map((p, i) => (
              <path key={i} d={outline(p.safe)} {...STYLE.safe} />
            ))}
          </>
        ) : (
          m.pages.map((p, i) => (
            <g key={i}>
              <path d={outline(p.bleed)} {...STYLE.bleed} />
              <path d={outline(p.trim, m.corners)} {...STYLE.trim} />
              {m.kind === 'spring' && <path d={outline(springZone(m, i as 0 | 1))} {...STYLE.zone} />}
              {m.backing && <path d={outline(m.backing)} {...STYLE.backing} />}
              <path d={outline(p.safe, m.corners, inset)} {...STYLE.safe} />
            </g>
          ))
        )}
        {m.kind === 'pack' && <PackSample box={first.safe} />}
        {m.folds.map((d) => (
          <path key={d} d={d} {...STYLE.fold} />
        ))}
        {m.holes.map((h, i) => (
          <circle key={i} cx={h.x} cy={h.y} r={h.r} {...(STYLE.hole as object)} />
        ))}
        {m.kind === 'staple' && (
          <>
            {m.legend.some((l) => l.mark === 'staple') && <path d={`M${m.width / 2} ${m.height * 0.2316}v26M${m.width / 2} ${m.height * 0.6788}v26`} {...STAPLE} />}
            <PageName x={first.trim.x + first.trim.w / 2} y={m.height / 2} text="Ліва сторінка" />
            <PageName x={m.pages[1].trim.x + first.trim.w / 2} y={m.height / 2} text="Права сторінка" />
          </>
        )}
        {m.kind === 'spring' && (
          <>
            <Wire m={m} />
            <PageName x={first.safe.x + first.safe.w / 2} y={m.height / 2} text="Ліва сторінка" />
            <PageName x={m.pages[1].safe.x + first.safe.w / 2} y={m.height / 2} text="Права сторінка" />
          </>
        )}
      </svg>
      <ul className="m-0 flex list-none flex-wrap justify-center gap-x-4 gap-y-1 p-0 text-xs leading-4">
        {m.legend.map((l) => (
          <li key={`${l.mark}${l.value}`} className="inline-flex items-center gap-1.5">
            <Mark mark={l.mark} />
            {l.name} <span className="num text-muted-foreground">{l.value}</span>
          </li>
        ))}
      </ul>
    </figure>
  )
}

const PageName = ({ x, y, text }: { x: number; y: number; text: string }) => (
  <text x={x} y={y} textAnchor="middle" dominantBaseline="middle" fill="var(--muted-foreground)" fontSize={12}>
    {text}
  </text>
)

function Mark({ mark }: { mark: LegendMark }) {
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden className="flex-none">
      {!isMark(mark) ? <path d="M7 2V12" {...STAPLE} /> : mark === 'hole' ? <circle cx={7} cy={7} r={5} {...(STYLE.hole as object)} /> : <path d={mark === 'fold' ? 'M7 1V13' : mark === 'kiss' ? 'M1 7H13' : 'M1 1H13V13H1Z'} {...STYLE[mark]} />}
    </svg>
  )
}

/** sample contours of a sticker pack: the real ones come with the layout of the client */
function PackSample({ box }: { box: Rect }) {
  const wide = box.w > box.h
  // drawn for a portrait 190 × 272 field
  const k = wide ? Math.min(box.w / 272.4, box.h / 190.3) : Math.min(box.w / 190.3, box.h / 272.4)
  const w = (wide ? 272.4 : 190.3) * k
  const h = (wide ? 190.3 : 272.4) * k
  const place = `translate(${box.x + (box.w - w) / 2} ${box.y + (box.h - h) / 2}) scale(${k})${wide ? ' rotate(-90) translate(-190.3 0)' : ''} translate(-10 -10)`
  return (
    <g transform={place} {...(STYLE.kiss as object)}>
      <circle cx={61.4} cy={56.3} r={38.1} />
      <rect x={114.7} y={23.6} width={72.3} height={35.4} rx={6} />
      <rect x={114.7} y={67.2} width={72.3} height={32.7} rx={16} />
      <path d="M65.2 176.1C8.1 141.8 27.1 96.1 65.2 124.7C103.3 96.1 122.3 141.8 65.2 176.1Z" />
      <circle cx={150.8} cy={148.9} r={32.4} />
      <rect x={23.3} y={195.2} width={163.7} height={27.2} rx={4} />
      <polygon points="55.7,227.7 63.0,242.4 79.2,244.8 67.4,256.2 70.2,272.4 55.7,264.8 41.1,272.4 43.9,256.2 32.1,244.8 48.4,242.4" />
      <circle cx={109} cy={255.1} r={19} />
      <rect x={139.4} y={236.1} width={47.6} height={35.4} rx={8} />
    </g>
  )
}

/** metal spring: a slot every 18 px and a double wire through it */
function Wire({ m }: { m: ProductSchemeModel }) {
  const left = springZone(m, 0)
  const right = springZone(m, 1)
  const xl = left.x + 4
  const xr = right.x + right.w - 11
  const n = Math.max(1, Math.floor((left.h - 8) / 18))
  const y0 = left.y + (left.h - (n * 18 - 8)) / 2
  const a = xl + 3.5
  const b = xr + 3.5
  const loop = (y: number) => `M${a} ${y + 1.1}C${a + 10} ${y - 1.9} ${b - 10} ${y - 1.9} ${b} ${y + 1.1}v2.8C${b - 10} ${y + 0.9} ${a + 10} ${y + 0.9} ${a} ${y + 3.9}Z`
  const slot = { fill: 'var(--card)', stroke: 'color-mix(in oklab, var(--foreground) 55%, var(--card))', strokeWidth: 0.75 }
  return (
    <>
      <defs>
        <linearGradient id="calc-wire" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#5b5f66" />
          <stop offset=".3" stopColor="#c9ccd1" />
          <stop offset=".5" stopColor="#ffffff" />
          <stop offset=".7" stopColor="#b4b8be" />
          <stop offset="1" stopColor="#4b4f56" />
        </linearGradient>
      </defs>
      {Array.from({ length: n }, (_, i) => y0 + i * 18).map((y) => (
        <g key={y}>
          <rect x={xl} y={y} width={7} height={10} {...slot} />
          <rect x={xr} y={y} width={7} height={10} {...slot} />
          <path d={loop(y)} fill="url(#calc-wire)" stroke="#55595f" strokeWidth={0.4} />
          <path d={loop(y + 4.8)} fill="url(#calc-wire)" stroke="#55595f" strokeWidth={0.4} />
        </g>
      ))}
    </>
  )
}
