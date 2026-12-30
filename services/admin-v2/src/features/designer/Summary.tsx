import { placeName } from '@/features/constructor/model/places'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import { Caption } from './fields'
import { mm, SIDE_NAME } from './model/labels'
import type { DesignerState } from './useDesigner'

/** a row for every print; a cup and a canvas always print the whole sheet */
export function PrintList({ d }: { d: DesignerState }) {
  if (!d.places.length) return null
  const canvas = d.geometry.get('face')?.canvas
  const blank = d.geometry.get('sheetFront')?.blank
  const rows: [string, number, number][] = blank
    ? d.places.map((p) => [SIDE_NAME[p.key], blank.width, blank.height])
    : canvas
    ? [['Лицева сторона', canvas.width, canvas.height], ...(canvas.wrapMm ? [['З підворотом', canvas.width + 2 * canvas.wrapMm, canvas.height + 2 * canvas.wrapMm] as [string, number, number]] : [])]
    : d.places.map((p) => [p.key === 'wrap' ? SIDE_NAME.wrap : placeName(p, d.places), p.width, p.height])
  return (
    <div>
      <Caption>Друк</Caption>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {rows.map(([name, w, h]) => (
          <li key={name} className="flex justify-between gap-3">
            <span>{name}</span>
            <span className="num text-muted-foreground">
              {mm(w)} × {mm(h)} мм
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Price({ calc, perItem }: { calc: DesignerState['calc']; perItem?: boolean }) {
  const total = calc.isError ? null : (calc.data?.total ?? null)
  const problem = calc.isError ? 'Не вдалося порахувати' : calc.data?.issues[0]?.message
  return (
    <div aria-live="polite" aria-busy={calc.pending} className={cn('num transition-opacity', calc.pending && 'opacity-60')}>
      <span className="block text-[13px] leading-4 text-muted-foreground">Вартість</span>
      <b className="block text-[32px] leading-10 font-bold tracking-[-0.01em]">{total === null ? '—' : formatMoney(total)}</b>
      {problem && !calc.pending ? <span className="block font-sans text-[13px] text-destructive">{problem}</span> : perItem && calc.data?.perItem != null && <span className="block text-[13px] text-muted-foreground">{formatMoney(calc.data.perItem)} / шт</span>}
    </div>
  )
}
