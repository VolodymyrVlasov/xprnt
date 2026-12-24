import { formatInt } from '@/lib/format'

import type { NoLayout, RollLayout, SheetLayout } from './layout'

const BOX = { w: 260, h: 180 }
const ITEM = 'color-mix(in oklch, var(--primary) 14%, transparent)'
const ITEM_LINE = 'color-mix(in oklch, var(--primary) 55%, transparent)'

/** «Розкладка»: the sheet to scale with the items of itemsPerSheet(); a roll is a strip */
export function SheetScheme({ layout, focus }: { layout: SheetLayout | RollLayout | NoLayout; focus: string | null }) {
  if (layout.kind === 'none') return <p className="m-0 text-center text-sm text-muted-foreground">{layout.reason}</p>
  if (layout.kind === 'roll') {
    const len = Math.max(layout.h * 2 + layout.gap, layout.rollW * 0.7)
    const k = Math.min(BOX.w / layout.rollW, BOX.h / len)
    const W = layout.rollW * k
    const H = len * k
    const rows = Math.max(1, Math.floor((len + layout.gap) / (layout.h + layout.gap)))
    const items = []
    const x0 = (layout.rollW - layout.across * layout.w - (layout.across - 1) * layout.gap) / 2
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < layout.across; c++) {
        const x = (x0 + c * (layout.w + layout.gap)) * k
        const y = (r * (layout.h + layout.gap) + layout.gap) * k
        items.push(layout.round ? <circle key={`${r}-${c}`} cx={x + (layout.w * k) / 2} cy={y + (layout.h * k) / 2} r={(layout.w * k) / 2} fill={ITEM} stroke={ITEM_LINE} /> : <rect key={`${r}-${c}`} x={x} y={y} width={layout.w * k} height={layout.h * k} fill={ITEM} stroke={ITEM_LINE} />)
      }
    return (
      <svg viewBox={`-4 -4 ${W + 8} ${H + 8}`} className="h-[190px] w-full" role="img" aria-label={`Рулон ${layout.rollW} мм, ${layout.across} в ряд`}>
        <rect x={0} y={0} width={W} height={H} fill="var(--background)" stroke="var(--foreground)" strokeOpacity={0.5} />
        <line x1={0} y1={H} x2={W} y2={H} stroke="var(--muted-foreground)" strokeDasharray="4 3" />
        {items}
        {focus === 'gap' && <rect x={0} y={0} width={W} height={layout.gap * k} fill="var(--warning)" opacity={0.35} />}
      </svg>
    )
  }
  const k = Math.min(BOX.w / layout.sheetW, BOX.h / layout.sheetH)
  const W = layout.sheetW * k
  const H = layout.sheetH * k
  const m = layout.margin * k
  const gridW = layout.cols * layout.w + Math.max(0, layout.cols - 1) * layout.gap
  const gridH = layout.rows * layout.h + Math.max(0, layout.rows - 1) * layout.gap
  const ox = (layout.sheetW - gridW) / 2
  const oy = (layout.sheetH - gridH) / 2
  const items = []
  for (let r = 0; r < layout.rows; r++)
    for (let c = 0; c < layout.cols; c++) {
      const x = (ox + c * (layout.w + layout.gap)) * k
      const y = (oy + r * (layout.h + layout.gap)) * k
      items.push(layout.round ? <circle key={`${r}-${c}`} cx={x + (layout.w * k) / 2} cy={y + (layout.h * k) / 2} r={(Math.min(layout.w, layout.h) * k) / 2} fill={ITEM} stroke={ITEM_LINE} /> : <rect key={`${r}-${c}`} x={x} y={y} width={layout.w * k} height={layout.h * k} fill={ITEM} stroke={ITEM_LINE} />)
    }
  return (
    <svg viewBox={`-4 -4 ${W + 8} ${H + 8}`} className="h-[190px] w-full" role="img" aria-label={`${layout.count} на аркуші ${layout.sheetW} × ${layout.sheetH} мм`}>
      <rect x={0} y={0} width={W} height={H} fill="var(--background)" stroke="var(--foreground)" strokeOpacity={0.6} />
      {m > 0 && <rect x={m} y={m} width={W - 2 * m} height={H - 2 * m} fill="none" stroke="var(--muted-foreground)" strokeDasharray="3 3" strokeWidth={0.8} />}
      {items}
      {layout.count === 0 && (
        <text x={W / 2} y={H / 2} textAnchor="middle" className="fill-destructive text-[11px]">
          Не вміщується на аркуш
        </text>
      )}
      {focus === 'bleed' && items.length > 0 && <rect x={ox * k} y={oy * k} width={layout.w * k} height={layout.h * k} fill="none" stroke="var(--destructive)" strokeWidth={2} />}
      {focus === 'gap' && layout.cols > 1 && <rect x={(ox + layout.w) * k} y={oy * k} width={Math.max(1, layout.gap * k)} height={gridH * k} fill="var(--warning)" opacity={0.6} />}
    </svg>
  )
}

/**
 * «Вимоги до макета»: cut line, bleed and safe zone of the default size. Bleed and the zone are drawn
 * schematically (not to scale), the numbers are real; the focused field highlights its zone.
 */
export function ItemScheme({ width, height, round, bleed, safe, focus }: { width: number; height: number; round: boolean; bleed: number; safe: number; focus: string | null }) {
  const maxW = 190
  const maxH = 130
  const k = Math.min(maxW / Math.max(1, width), maxH / Math.max(1, height))
  const W = Math.max(40, width * k)
  const H = round ? W : Math.max(30, height * k)
  const B = 8
  const S = 10
  const x0 = 20
  const y0 = 12
  const red = 'var(--destructive)'
  const green = 'var(--success)'
  const hiB = focus === 'bleed'
  const hiS = focus === 'safe'
  return (
    <div className="flex flex-col items-center gap-2">
      <svg viewBox={`0 0 ${W + 2 * B + 100} ${H + 2 * B + 40}`} className="h-[190px] w-full" role="img" aria-label="Схема виробу: лінія різу, виліт, безпечна зона">
        {round ? (
          <>
            <circle cx={x0 + B + W / 2} cy={y0 + B + H / 2} r={W / 2 + B} fill={red} fillOpacity={hiB ? 0.22 : 0.08} stroke={red} strokeDasharray="4 3" />
            <circle cx={x0 + B + W / 2} cy={y0 + B + H / 2} r={W / 2} fill="var(--background)" stroke="var(--foreground)" strokeWidth={1.5} />
            <circle cx={x0 + B + W / 2} cy={y0 + B + H / 2} r={Math.max(4, W / 2 - S)} fill={green} fillOpacity={hiS ? 0.25 : 0.08} stroke={green} strokeDasharray="4 3" />
          </>
        ) : (
          <>
            <rect x={x0} y={y0} width={W + 2 * B} height={H + 2 * B} fill={red} fillOpacity={hiB ? 0.22 : 0.08} stroke={red} strokeDasharray="4 3" />
            <rect x={x0 + B} y={y0 + B} width={W} height={H} fill="var(--background)" stroke="var(--foreground)" strokeWidth={1.5} />
            <rect x={x0 + B + S} y={y0 + B + S} width={Math.max(4, W - 2 * S)} height={Math.max(4, H - 2 * S)} fill={green} fillOpacity={hiS ? 0.25 : 0.08} stroke={green} strokeDasharray="4 3" />
          </>
        )}
        <text x={x0 + B + W / 2} y={y0 + 2 * B + H + 16} textAnchor="middle" className="fill-muted-foreground text-[11px]">
          {round ? `Ø ${formatInt(width)} мм` : `${formatInt(width)} мм`}
        </text>
        {!round && (
          <text x={x0 + 2 * B + W + 8} y={y0 + B + H / 2 + 4} className="fill-muted-foreground text-[11px]">
            {formatInt(height)} мм
          </text>
        )}
      </svg>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed border-destructive" />
          Виліт {formatInt(bleed)} мм
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-foreground" />
          Лінія різу
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed border-success" />
          Безпечна зона {formatInt(safe)} мм
        </span>
      </div>
    </div>
  )
}
