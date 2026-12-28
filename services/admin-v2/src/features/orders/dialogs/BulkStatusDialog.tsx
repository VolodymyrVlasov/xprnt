import { ArrowRight, Info, TriangleAlert } from 'lucide-react'

import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ORDER_STATUS_LABEL } from '@/lib/status'
import type { Order, OrderStatus } from '@/types'

const PRODUCTION: OrderStatus[] = ['execution', 'printing', 'printed', 'postprint']

function Mono({ children }: { children: React.ReactNode }) {
  return <span className="mono">{children}</span>
}

/** Orders-BulkStatus: «було → стане», skipped orders, warnings; «Скасовано» — destructive button. */
export function BulkStatusDialog({
  open,
  onOpenChange,
  target,
  selected,
  allowedIds,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  target: OrderStatus | null
  selected: Order[]
  allowedIds: string[]
  onConfirm: () => void
}) {
  if (!target) return null
  const will = selected.filter((o) => allowedIds.includes(o.id))
  const skipped = selected.filter((o) => !allowedIds.includes(o.id))
  const label = ORDER_STATUS_LABEL[target]
  const fromLabels = [...new Set(will.map((o) => `«${ORDER_STATUS_LABEL[o.status]}»`))]
  const preflight = will.filter((o) => o.preflight_warning && PRODUCTION.includes(target))
  const unpaid = will.filter((o) => o.payment_status !== 'paid' && PRODUCTION.includes(target))
  const cancel = target === 'canceled'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[520px] gap-4 sm:max-w-[520px]" showCloseButton={false}>
        <DialogHeader className="gap-2">
          <DialogTitle className="text-xl leading-7 tracking-[-0.01em]">
            Змінити стан {will.length} з {selected.length} замовлень на «{label}»?
          </DialogTitle>
          <DialogDescription>
            Замовлення{' '}
            {will.map((o, i) => (
              <span key={o.id}>
                {i > 0 && (i === will.length - 1 ? ' і ' : ', ')}
                <Mono>{o.number}</Mono>
              </span>
            ))}{' '}
            {will.length === 1 ? 'перейде' : 'перейдуть'} з {fromLabels.join(', ')} в «{label}». Клієнтам надійде сповіщення про зміну статусу.
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-56 flex-col gap-1.5 overflow-auto">
          {will.map((o) => (
            <div key={o.id} className="flex items-center justify-between gap-3">
              <Mono>{o.number}</Mono>
              <span className="flex items-center gap-2">
                <StatusBadge status={o.status} />
                <ArrowRight className="size-4 text-muted-foreground" />
                <StatusBadge status={target} />
              </span>
            </div>
          ))}
        </div>
        {skipped.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-lg bg-info-soft px-4 py-3 text-info">
            <Info className="mt-0.5 size-4 flex-none" />
            <span>
              {skipped.map((o, i) => (
                <span key={o.id}>
                  {i > 0 && ', '}
                  <Mono>{o.number}</Mono> («{ORDER_STATUS_LABEL[o.status]}»)
                </span>
              ))}{' '}
              — перехід недоступний, {skipped.length === 1 ? 'його' : 'їх'} пропущено.
            </span>
          </div>
        )}
        {preflight.map((o) => (
          <div key={o.id} className="flex items-start gap-2.5 rounded-lg bg-warning-soft px-4 py-3 text-warning">
            <TriangleAlert className="mt-0.5 size-4 flex-none" />
            <span>
              У <Mono>{o.number}</Mono> макет має помилку перевірки ({o.preflight_warning?.replace('Макет: ', '')}). Переконайтеся, що клієнт погодив друк.
            </span>
          </div>
        ))}
        {unpaid.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-lg bg-warning-soft px-4 py-3 text-warning">
            <TriangleAlert className="mt-0.5 size-4 flex-none" />
            <span>
              Не оплачено: {unpaid.map((o, i) => <span key={o.id}>{i > 0 && ', '}<Mono>{o.number}</Mono></span>)}. У роботу без оплати — лише за договором і в межах ліміту.
            </span>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} autoFocus>
            Скасувати
          </Button>
          <Button variant={cancel ? 'destructive' : 'default'} disabled={!will.length} onClick={onConfirm}>
            {cancel ? 'Скасувати замовлення' : 'Змінити статус'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
