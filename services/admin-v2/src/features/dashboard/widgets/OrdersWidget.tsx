import { Plus, Search } from 'lucide-react'
import { Link, useNavigate } from 'react-router'

import { CountBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { notImplemented } from '@/lib/notImplemented'

import { useReadyOrders } from '../api'
import { WIDGETS } from '../widgetRegistry'
import type { WidgetProps } from './types'
import { WidgetCard, WidgetError, WidgetSkeleton } from './WidgetCard'

/** «Замовлення»: create, issue by number/TTN/phone, ready for pickup. */
export function OrdersWidget({ w, edit }: WidgetProps) {
  const q = useReadyOrders()
  const navigate = useNavigate()

  return (
    <WidgetCard w={w} edit={edit} icon={WIDGETS.orders.icon} title="Замовлення" titleId="w-ord" action="Журнал" onAction={() => navigate('/orders')}>
      <Button className="w-full" onClick={() => navigate('/orders/new')}>
        <Plus />
        Створити замовлення
      </Button>
      <form
        className="flex flex-col gap-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          notImplemented('Видача замовлення')
        }}
      >
        <label htmlFor="issue-search" className="text-[13px] leading-[18px] font-medium">
          Видати замовлення
        </label>
        <div className="flex items-center gap-2">
          <div className="relative flex flex-1 items-center">
            <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
            <Input id="issue-search" className="pl-8" placeholder="Номер, ТТН або телефон клієнта" />
          </div>
          <Button type="submit" variant="outline">
            Знайти
          </Button>
        </div>
      </form>
      {q.isError ? (
        <WidgetError error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <WidgetSkeleton rows={3} height={36} />
      ) : (
        <div className="flex flex-col">
          <div className="flex items-center justify-between pb-1">
            <span className="anno">Готові до видачі</span>
            <CountBadge>{q.data.total}</CountBadge>
          </div>
          {q.data.items.slice(0, 3).map((o) => (
            <div key={o.order_id} className="flex items-center gap-2.5 border-t py-2">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">
                  <Link to={`/orders/${o.order_number}`} className="mono no-underline hover:underline">
                    {o.order_number}
                  </Link>{' '}
                  <span className="text-muted-foreground">· {o.customer_name}</span>
                </span>
                <span className="text-xs leading-4 text-muted-foreground">{o.summary}</span>
              </div>
              <Button variant="outline" size="sm" onClick={() => notImplemented(`Видати ${o.order_number}`)}>
                Видати
              </Button>
            </div>
          ))}
        </div>
      )}
    </WidgetCard>
  )
}
