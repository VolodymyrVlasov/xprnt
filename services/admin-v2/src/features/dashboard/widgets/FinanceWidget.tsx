import { TrendingDown, TrendingUp } from 'lucide-react'

import { formatInt, formatMoney, formatPercent, formatRange } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { FinanceTotals } from '@/types'

import { useFinance } from '../api'
import { prevRange } from '../period'
import { WIDGETS } from '../widgetRegistry'
import { PeriodControl } from './PeriodControl'
import type { WidgetProps } from './types'
import { WidgetCard, WidgetError, WidgetSkeleton } from './WidgetCard'

type Kpi = { key: keyof FinanceTotals; label: string; money: boolean; delta: 'pct' | 'abs' }

const KPIS: Kpi[] = [
  { key: 'revenue', label: 'Виручка', money: true, delta: 'pct' },
  { key: 'orders', label: 'Замовлення', money: false, delta: 'abs' },
  { key: 'avg_check', label: 'Середній чек', money: true, delta: 'pct' },
  { key: 'quote_requests', label: 'Запити на розрахунок', money: false, delta: 'abs' },
]

const MINUS = '−'
const avgCheck = (t: FinanceTotals) => (t.orders ? formatMoney(t.avg_check, 0) : '—')

function Delta({ cur, prev, kind, vs }: { cur: number; prev: number; kind: 'pct' | 'abs'; vs: string }) {
  // nothing to compare with
  if (kind === 'pct' && prev <= 0) return <span className="text-[13px] leading-[18px] text-muted-foreground">— до {vs}</span>
  const diff = cur - prev
  const up = diff >= 0
  const text = kind === 'pct' ? formatPercent((Math.abs(diff) / prev) * 100) : formatInt(Math.abs(diff))
  const Icon = up ? TrendingUp : TrendingDown
  return (
    <span className="flex items-center gap-1.5 text-[13px] leading-[18px] text-muted-foreground">
      <span className={cn('num inline-flex items-center gap-0.5 font-medium', up ? 'text-success' : 'text-destructive')}>
        <Icon className="size-4" />
        {up ? '+' : MINUS}
        {text}
      </span>
      до {vs}
    </span>
  )
}

/** Widget-Finance: KPI with delta vs. the same stretch of the previous period + table by company. */
export function FinanceWidget({ w, edit, period, setPeriod }: WidgetProps) {
  const q = useFinance(period)
  const prev = prevRange(period)
  const vs = formatRange(prev.from, prev.to)

  return (
    <WidgetCard w={w} edit={edit} icon={WIDGETS.finance.icon} title="Фінанси" titleId="w-fin" controls={<PeriodControl value={period} onChange={setPeriod} />}>
      {q.isError ? (
        <WidgetError error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <WidgetSkeleton rows={5} height={28} />
      ) : (
        <>
          <div className={cn('grid gap-3', w === 1 ? 'grid-cols-2 phone:grid-cols-2' : 'grid-cols-4 phone:grid-cols-2 phone:gap-2')}>
            {KPIS.map((k) => (
              <div key={k.key} className="flex flex-col gap-0.5 rounded-md border px-3.5 py-3">
                <span className="text-xs leading-4 text-muted-foreground">{k.label}</span>
                <span className="num text-[22px] leading-[30px] font-semibold tracking-[-0.015em]">
                  {k.key === 'avg_check' ? avgCheck(q.data.total) : k.money ? formatMoney(q.data.total[k.key], 0) : formatInt(q.data.total[k.key])}
                </span>
                <Delta cur={q.data.total[k.key]} prev={q.data.prev[k.key]} kind={k.delta} vs={vs} />
              </div>
            ))}
          </div>
          <div className="overflow-x-auto rounded-md border">
            <table className="tbl tbl-sub num w-full border-collapse text-[13px] leading-[18px]">
              <thead>
                <tr className="[&>th]:h-8 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:font-medium [&>th]:whitespace-nowrap [&>th]:text-muted-foreground">
                  <th className="text-left">Компанія</th>
                  <th className="text-right">Виручка</th>
                  <th className="text-right">Замовлення</th>
                  <th className="text-right">Сер. чек</th>
                  <th className="text-right">Запити</th>
                </tr>
              </thead>
              <tbody className="[&_td]:h-8 [&_td]:px-3 [&_td]:py-1.5 [&_tr:not(:last-child)>td]:border-b">
                {q.data.by_company.map((c) => (
                  <tr key={c.company_id}>
                    <td className="font-medium">{c.name}</td>
                    <td className="text-right">{formatMoney(c.revenue, 0)}</td>
                    <td className="text-right">{formatInt(c.orders)}</td>
                    <td className="text-right">{avgCheck(c)}</td>
                    <td className="text-right">{formatInt(c.quote_requests)}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td>Разом</td>
                  <td className="text-right">{formatMoney(q.data.total.revenue, 0)}</td>
                  <td className="text-right">{formatInt(q.data.total.orders)}</td>
                  <td className="text-right">{avgCheck(q.data.total)}</td>
                  <td className="text-right">{formatInt(q.data.total.quote_requests)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </WidgetCard>
  )
}
