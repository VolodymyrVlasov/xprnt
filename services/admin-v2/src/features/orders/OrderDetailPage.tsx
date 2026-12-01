import { ArrowLeft, CircleAlert, FileClock, LoaderCircle, UserCheck } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { RightRail } from '@/components/shared/RightRail'
import { StateBlock } from '@/components/shared/StateBlock'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { ApiError } from '@/lib/api'
import { formatDateTime, formatMoney } from '@/lib/format'
import { CAPABILITIES } from '@/lib/permissions'

import { useAcceptOrder, useOrderDetail } from './api'
import { DeliveryCell, PaymentIcon } from './cells'

/** /orders/:id — :id is the order NUMBER (W-2481). Full document is a later stage. */
export function OrderDetailPage() {
  const { id = '' } = useParams()
  const ref = decodeURIComponent(id)
  const navigate = useNavigate()
  const user = useCurrentUser()
  const caps = CAPABILITIES[user.role.role]
  const q = useOrderDetail(ref)
  const accept = useAcceptOrder()

  if (q.isError)
    return (
      <section className="mt-2 rounded-lg border bg-card">
        <StateBlock
          className="min-h-[420px]"
          tone="error"
          icon={<CircleAlert />}
          title={q.error instanceof ApiError && q.error.status === 404 ? `Замовлення ${ref} не знайдено` : 'Не вдалося завантажити замовлення'}
          text={q.error instanceof ApiError ? q.error.detail : undefined}
        >
          <Button variant="outline" onClick={() => navigate('/orders')}>
            <ArrowLeft />
            До журналу
          </Button>
        </StateBlock>
      </section>
    )
  if (!q.data) return <Skeleton className="h-[320px] w-full" />

  const o = q.data
  const isNew = !o.manager_id
  return (
    <>
      <div className="flex items-center gap-2">
        {isNew && caps.canEditOrder && (
          <Button
            disabled={accept.isPending}
            onClick={() =>
              accept.mutate(o.number, {
                onSuccess: () => toast.success(`Замовлення ${o.number} прийнято`, { description: 'Ви — відповідальний менеджер. Воно перейшло в групу «Замовлення».' }),
                onError: () => toast.error('Не вдалося прийняти замовлення'),
              })
            }
          >
            {accept.isPending ? <LoaderCircle className="animate-spin" /> : <UserCheck />}
            {accept.isPending ? 'Приймаємо…' : 'Прийняти'}
          </Button>
        )}
        <Button variant="ghost" onClick={() => navigate('/orders')}>
          <ArrowLeft />
          До журналу
        </Button>
      </div>

      <section className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center gap-3 border-b px-6 py-4">
          <span className="mono text-xl">{o.number}</span>
          <StatusBadge status={o.status} />
          {isNew && (
            <span className="inline-flex h-[22px] items-center gap-1.5 rounded-sm bg-info-soft px-2 text-xs font-medium text-info">
              <span className="dot-live" />
              Нове · не прийняте менеджером
            </span>
          )}
          <span className="num ml-auto text-[13px] text-muted-foreground">створено {formatDateTime(o.created_at)}</span>
        </div>
        <div className="grid grid-cols-4 gap-6 px-6 py-5">
          <Field label="Клієнт">
            <div className="font-medium">{o.customer_name}</div>
            <div className="text-xs text-muted-foreground">{o.contact_name}</div>
          </Field>
          {caps.canSeePrices && (
            <Field label="Сума">
              <span className="num flex items-center gap-2 text-lg font-semibold">
                <PaymentIcon status={o.payment_status} />
                {formatMoney(o.total_price)}
              </span>
            </Field>
          )}
          <Field label="Доставка">
            <DeliveryCell order={o} />
          </Field>
          <Field label="Відповідальний">{o.manager_name ?? <span className="text-muted-foreground">не призначено</span>}</Field>
          <div className="col-span-4 text-[13px] text-muted-foreground">{o.summary}</div>
        </div>
        <StateBlock className="border-t py-10" icon={<FileClock />} title="Деталі замовлення — наступний етап" text="Позиції, реквізити в мегаменю, оплата, доставка й хронологія зʼявляться разом з документом «Замовлення»." />
      </section>
      <RightRail />
    </>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs leading-4 text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  )
}
