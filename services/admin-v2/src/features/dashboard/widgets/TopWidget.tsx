import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'

import { Segmented } from '@/components/shared/Segmented'
import { formatInt, formatMoney } from '@/lib/format'

import { useCategoryProducts, useTopCategories } from '../api'
import { WIDGETS } from '../widgetRegistry'
import type { WidgetProps } from './types'
import { NoSales, WidgetCard, WidgetError, WidgetSkeleton } from './WidgetCard'

type Metric = 'revenue' | 'orders'
interface Row {
  id: string
  name: string
  revenue: number
  /** orders */
  qty: number
}

const valueOf = (r: Row, m: Metric) => (m === 'revenue' ? r.revenue : r.qty)

function Rows({ rows, metric, onPick }: { rows: Row[]; metric: Metric; onPick?: (r: Row) => void }) {
  const max = Math.max(1, ...rows.map((r) => valueOf(r, metric)))
  return (
    <div className="flex flex-col gap-1.5">
      {rows.map((r, i) => {
        const value = metric === 'revenue' ? formatMoney(r.revenue, 0) : `${formatInt(r.qty)} зам.`
        const extra = metric === 'revenue' ? `${formatInt(r.qty)} зам.` : formatMoney(r.revenue, 0)
        const content = (
          <>
            <span className="num w-4 flex-none text-muted-foreground">{i + 1}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{r.name}</span>
                <span className="num whitespace-nowrap">
                  {value} <span className="text-muted-foreground">· {extra}</span>
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-sm bg-muted">
                <div className="h-full rounded-sm bg-chart-1" style={{ width: `${Math.round((Math.max(0, valueOf(r, metric)) / max) * 100)}%` }} />
              </div>
            </div>
            {onPick && <ChevronRight className="size-4 flex-none text-muted-foreground" />}
          </>
        )
        return onPick ? (
          <button
            key={r.id}
            type="button"
            onClick={() => onPick(r)}
            className="-mx-2 flex cursor-pointer items-center gap-3 rounded-md border-none bg-transparent px-2 py-1.5 text-left text-inherit hover:bg-accent"
          >
            {content}
          </button>
        ) : (
          <div key={r.id} className="-mx-2 flex items-center gap-3 px-2 py-1.5">
            {content}
          </div>
        )
      })}
    </div>
  )
}

/** Widget-Top: top-5 categories; a row drills down to the category's top products (same height). */
export function TopWidget({ w, edit, period }: WidgetProps) {
  const navigate = useNavigate()
  const [metric, setMetric] = useState<Metric>('revenue')
  const [category, setCategory] = useState<Row | null>(null)
  const top = useTopCategories(period, metric)
  const products = useCategoryProducts(period, category?.id ?? null, metric)
  const q = category ? products : top

  return (
    <WidgetCard
      w={w}
      edit={edit}
      icon={WIDGETS.top.icon}
      title="Топ-5 категорій"
      titleId="w-top"
      onAction={() => navigate(category ? `/analytics/categories?category=${category.id}` : '/analytics/categories')}
      controls={
        <Segmented
          ariaLabel="Показник"
          value={metric}
          onChange={setMetric}
          options={[
            { value: 'revenue', label: 'Виручка' },
            { value: 'orders', label: 'К-сть' },
          ]}
        />
      }
    >
      {category && (
        <nav aria-label="Навігація віджета" className="-mb-1.5 flex items-center gap-1.5 text-[13px] leading-[18px] text-muted-foreground">
          <button type="button" className="cursor-pointer border-none bg-transparent p-0 text-muted-foreground hover:text-foreground hover:underline" onClick={() => setCategory(null)}>
            Усі категорії
          </button>
          <ChevronRight className="size-3.5" />
          <span className="font-medium text-foreground">{category.name}</span>
        </nav>
      )}
      {q.isError ? (
        <WidgetError error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <WidgetSkeleton rows={5} height={30} />
      ) : q.data.length === 0 ? (
        <NoSales />
      ) : (
        <Rows rows={q.data} metric={metric} onPick={category ? undefined : setCategory} />
      )}
      {!category && <span className="text-xs leading-4 text-muted-foreground">Натисніть категорію, щоб побачити її топ товарів</span>}
    </WidgetCard>
  )
}
