import { CircleAlert, TriangleAlert } from 'lucide-react'
import { Link, useNavigate } from 'react-router'

import { CountBadge, StatusBadge } from '@/components/shared/StatusBadge'
import { cn } from '@/lib/utils'

import { useAttention } from '../api'
import { WIDGETS } from '../widgetRegistry'
import type { WidgetProps } from './types'
import { WidgetCard, WidgetError, WidgetSkeleton } from './WidgetCard'

/** the badge has the whole number */
const SHOWN = 8

/** «Потребують уваги»: overdue in paid/execution/printing, preflight errors, unknown payments, unpaid. */
export function AttentionWidget({ w, edit }: Pick<WidgetProps, 'w' | 'edit'>) {
  const q = useAttention()
  const navigate = useNavigate()

  return (
    <WidgetCard
      w={w}
      edit={edit}
      icon={WIDGETS.attention.icon}
      title="Потребують уваги"
      titleId="w-att"
      action="У журналі"
      onAction={() => navigate('/orders')}
      badge={q.data ? <CountBadge>{q.data.total}</CountBadge> : null}
    >
      {q.isError ? (
        <WidgetError error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <WidgetSkeleton rows={5} height={24} />
      ) : (
        <div className="-m-4 overflow-x-auto">
          <table className="tbl tbl-sub mob-list num w-full border-collapse text-[13px] leading-[18px]">
            <thead>
              <tr className="[&>th]:h-8 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:text-left [&>th]:font-medium [&>th]:whitespace-nowrap [&>th]:text-muted-foreground">
                <th>Номер</th>
                <th>Клієнт</th>
                <th>Статус</th>
                <th>Причина</th>
              </tr>
            </thead>
            <tbody className="[&_td]:h-8 [&_td]:px-3 [&_td]:py-1.5 [&_tr:not(:last-child)>td]:border-b">
              {q.data.items.slice(0, SHOWN).map((a) => {
                const Icon = a.severity === 'error' ? CircleAlert : TriangleAlert
                return (
                  <tr key={a.link ?? a.order_id}>
                    <td className="m-l1 whitespace-nowrap">
                      <Link to={a.order_number ? `/orders/${a.order_number}` : a.link!} className="mono no-underline hover:underline">
                        {a.order_number || 'Банк'}
                      </Link>
                    </td>
                    <td className="m-w2">{a.customer_name}</td>
                    <td className="m-r1">
                      {a.status && <StatusBadge status={a.status} />}
                    </td>
                    <td className="m-w3">
                      <span className={cn('inline-flex items-center gap-1', a.severity === 'error' ? 'text-destructive' : 'text-warning')}>
                        <Icon className="size-4 flex-none" />
                        {a.link ? (
                          <Link to={a.link} className="text-inherit underline-offset-2 hover:underline">
                            {a.reason}
                          </Link>
                        ) : (
                          a.reason
                        )}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </WidgetCard>
  )
}
