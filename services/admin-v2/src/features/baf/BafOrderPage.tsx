import { ArrowRight, CircleAlert, UserRound } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'

import { usePageTitle } from '@/lib/usePageTitle'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { Requisites } from '@/features/money/parts'
import { formatDate, formatMoney } from '@/lib/format'
import { CAPABILITIES } from '@/lib/permissions'
import { cn } from '@/lib/utils'

import { useBafOrder } from './api'
import { LinesTable } from './checks'
import { clientOf } from './OpenOrders'

/** /orders/baf/:id: an order as it was in BAF, read only (Baf-Order) */
export function BafOrderPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const caps = CAPABILITIES[useCurrentUser().role.role]
  const q = useBafOrder(id)
  const o = q.data
  usePageTitle(`Замовлення BAF ${o?.number ?? ''}`.trim())
  if (q.isError)
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Замовлення BAF не знайдено" />
      </section>
    )
  if (!o) return <Skeleton className="h-[420px]" />
  const card = o.contactId ? `/clients/contacts/${o.contactId}` : o.companyId ? `/clients/companies/${o.companyId}` : null
  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        {o.orderNumber ? (
          <Button onClick={() => navigate(`/orders/${o.orderNumber}`)}>
            <ArrowRight />
            {o.orderNumber}
          </Button>
        ) : (
          caps.canCreateOrder && (
            <Button onClick={() => navigate(`/orders/new?baf=${o.id}`)}>
              <ArrowRight />
              Перетворити на замовлення
            </Button>
          )
        )}
        {card && (
          <Button variant="outline" onClick={() => navigate(card)}>
            <UserRound />
            Клієнт
          </Button>
        )}
      </div>
      <Requisites
        label="Реквізити"
        items={[
          { label: 'Контакт · Платник', value: clientOf(o), flex: 2 },
          { label: 'Дата', value: formatDate(o.date) },
          { label: 'Стан у BAF', value: o.state || '—' },
          { label: 'Оплата', value: o.payment || '—' },
          { label: 'Менеджер', value: o.manager || '—' },
        ]}
      />
      <section aria-label="Вироби" className="min-h-0 flex-1 overflow-auto rounded-lg border bg-card">
        {o.lines.length ? <LinesTable lines={o.lines} prices={caps.canSeePrices} /> : <div className="grid h-full min-h-32 place-items-center text-sm text-muted-foreground">Виробів у файлі не було</div>}
      </section>
      {caps.canSeePrices && (
        <section aria-label="Підсумок" className="flex h-[76px] flex-none items-center justify-between gap-6 rounded-lg border bg-card px-5 py-3">
          <Sum label="Сума" value={o.total} />
          <Sum label="Оплачено" value={o.paid} />
          <Sum label="Разом" value={o.total} big />
        </section>
      )}
    </>
  )
}

export function Sum({ label, value, big }: { label: string; value: number; big?: boolean }) {
  return (
    <div className={cn('flex flex-col', big && 'items-end')}>
      <span className="text-xs leading-4 whitespace-nowrap text-muted-foreground">{label}</span>
      <span className={cn('num', big && 'text-[22px] leading-[30px] font-semibold')}>{formatMoney(value)}</span>
    </div>
  )
}
