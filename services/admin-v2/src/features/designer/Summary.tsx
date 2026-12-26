import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import { Caption } from './fields'
import { mm, SIDE_NAME } from './model/labels'
import type { DesignerState } from './useDesigner'

export function PrintList({ places }: { places: DesignerState['places'] }) {
  if (!places.length) return null
  return (
    <div>
      <Caption>Друк</Caption>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {places.map((p) => (
          <li key={p.key} className="flex justify-between gap-3">
            <span>{SIDE_NAME[p.key]}</span>
            <span className="num text-muted-foreground">
              {mm(p.width)} × {mm(p.height)} мм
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
