import { format } from 'date-fns'
import { Check, Layers, Repeat } from 'lucide-react'

import { StatusBadge } from '@/components/shared/StatusBadge'
import { formatMoney } from '@/lib/format'
import { PAYMENT_STATUS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'
import type { Order } from '@/types'

import { BranchCell, PAY_CLASS, PAY_ICON } from './cells'
import type { DeadlineInfo } from './deadline'

/** height of the card: the list is virtual, so all are the same */
export const CARD_H = 104
export const CARD_H_BRANCH = 128

/** An order in the journal on a phone (Mob-Orders): number and sum, client, state and deadline. */
export function OrderCard({ order: o, info, showPrices, showBranch }: { order: Order; info: DeadlineInfo; showPrices: boolean; showBranch: boolean }) {
  const Pay = PAY_ICON[o.payment_status] ?? Check
  const hot = info.kind === 'overdue' || info.kind === 'today' || info.kind === 'urgent'
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="mono text-[15px]">{o.number}</span>
        {o.super_order_id && <Layers className="size-3.5 flex-none text-muted-foreground" aria-label={`У зведеному ${o.super_order_id}`} />}
        {o.is_reprint && <Repeat className="size-3.5 flex-none text-warning" aria-label="Передрук" />}
        <span className="ml-auto flex items-center gap-2">
          {showPrices && <span className="num text-[15px] font-semibold whitespace-nowrap">{formatMoney(o.total_price)}</span>}
          <span role="img" aria-label={PAYMENT_STATUS_LABEL[o.payment_status]} className={cn('grid size-5 flex-none place-items-center rounded-full', PAY_CLASS[o.payment_status])}>
            <Pay className="size-3" />
          </span>
        </span>
      </div>
      <div className="truncate text-sm">
        {o.customer_name}
        <span className="text-muted-foreground"> · {o.contact_name}</span>
      </div>
      {showBranch && (
        <div className="truncate text-xs [&>*]:inline [&>div]:ml-1.5">
          <BranchCell order={o} />
        </div>
      )}
      <div className="flex min-w-0 items-center gap-2">
        <StatusBadge status={o.status} />
        {o.finish_at && (
          <span className={cn('num ml-auto truncate text-[13px]', hot ? 'font-medium text-destructive' : 'text-muted-foreground')}>
            {info.sub ?? `до ${format(new Date(o.finish_at), o.deadline_has_time ? 'dd.MM HH:mm' : 'dd.MM')}`}
          </span>
        )}
      </div>
    </div>
  )
}
