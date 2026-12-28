import { format } from 'date-fns'
import { Check, CircleAlert, Clock4, Layers, Repeat, Undo2, X } from 'lucide-react'
import { Link } from 'react-router'

import { useBranches } from '@/components/order/requisites/api'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { useBranchScope } from '@/features/branches/scope'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatDateTime, formatMoney } from '@/lib/format'
import { PAYMENT_STATUS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'
import type { Order, PaymentStatus } from '@/types'

import type { DeadlineInfo } from './deadline'
import { CHANNEL_LABEL } from './filters'

// ---------------------------------------------------------------- deadline / urgency

export function DeadlineCell({ order, info }: { order: Order; info: DeadlineInfo }) {
  if (!order.finish_at) return <span className="text-muted-foreground">—</span>
  const d = new Date(order.finish_at)
  const text = order.deadline_has_time ? format(d, 'dd.MM.yyyy HH:mm') : format(d, 'dd.MM.yyyy')
  if (info.kind === 'overdue')
    return (
      <>
        <span className="inline-flex items-center gap-1 font-medium whitespace-nowrap text-destructive">
          <CircleAlert className="size-4" />
          <span className="num">{text}</span>
        </span>
        <div className="text-xs leading-4 text-destructive">{info.sub}</div>
      </>
    )
  if (info.kind === 'urgent')
    return (
      <>
        <span className="num font-semibold">{text}</span>
        <div className="inline-flex items-center gap-1 text-[11px] leading-[14px] font-semibold tracking-[0.03em] text-destructive uppercase">
          <Clock4 className="size-3.5" />
          {info.sub}
        </div>
      </>
    )
  if (info.kind === 'today')
    return (
      <>
        <span className="num font-semibold">{text}</span>
        <div className="text-xs leading-4 text-destructive">{info.sub}</div>
      </>
    )
  return <span className="num">{text}</span>
}

// ---------------------------------------------------------------- payment

export const PAY_ICON: Record<PaymentStatus, typeof Check> = { paid: Check, pending: Clock4, refunded: Undo2, failed: X }
export const PAY_CLASS: Record<PaymentStatus, string> = {
  paid: 'bg-payment-paid text-payment-paid-foreground',
  pending: 'bg-payment-pending text-payment-pending-foreground',
  refunded: 'bg-payment-refunded text-payment-refunded-foreground',
  failed: 'bg-payment-failed text-payment-failed-foreground',
}

export function PaymentIcon({ status }: { status: PaymentStatus }) {
  const Icon = PAY_ICON[status]
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span aria-label={PAYMENT_STATUS_LABEL[status]} className={cn('inline-grid size-6 place-items-center rounded-full', PAY_CLASS[status])}>
          <Icon className="size-3.5" />
        </span>
      </TooltipTrigger>
      <TooltipContent>{PAYMENT_STATUS_LABEL[status]}</TooltipContent>
    </Tooltip>
  )
}

// ---------------------------------------------------------------- other cells

export function NumberCell({ order }: { order: Order }) {
  return (
    <>
      <span className="inline-flex items-center gap-1.5">
        <span className="mono text-foreground">{order.number}</span>
        {order.super_order_id && (
          <Link to={`/super-orders/${encodeURIComponent(order.super_order_id)}`} aria-label={`У зведеному ${order.super_order_id}`} title={`У зведеному ${order.super_order_id}`} onDoubleClick={(e) => e.stopPropagation()} className="flex text-muted-foreground hover:text-primary">
            <Layers className="size-3.5" />
          </Link>
        )}
        {order.is_reprint && (
          <span className="inline-flex h-[18px] items-center gap-1 rounded-sm border border-warning px-1 text-[11px] font-medium text-warning">
            <Repeat className="size-3" />
            Передрук
          </span>
        )}
      </span>
      <div className="num text-xs leading-4 text-muted-foreground">{formatDateTime(order.created_at)}</div>
    </>
  )
}

export function ClientCell({ order }: { order: Order }) {
  return (
    <>
      <div className="flex min-w-0 items-center gap-1.5 font-medium">
        {order.vchasno && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                aria-label="Документи у Вчасно.ЕДО"
                className="inline-flex h-5 flex-none items-center rounded-[4px] border px-1.5 text-[11px] leading-none font-medium text-foreground"
              >
                ЕДО
              </span>
            </TooltipTrigger>
            <TooltipContent>Документи у Вчасно.ЕДО</TooltipContent>
          </Tooltip>
        )}
        <span className="truncate">{order.customer_name}</span>
      </div>
      <div className="truncate text-xs leading-4 text-muted-foreground">{order.contact_name}</div>
    </>
  )
}

/** who hands the order over; under it — who makes it, if it is another branch */
export function BranchCell({ order }: { order: Order }) {
  const branches = useBranches().data
  const name = (id: string) => branches?.find((b) => b.id === id)?.name ?? ''
  return (
    <>
      <span className="block truncate">{name(order.branch_id)}</span>
      {order.production_branch_id !== order.branch_id && <div className="truncate text-xs leading-4 text-muted-foreground">виготовляє {name(order.production_branch_id)}</div>}
    </>
  )
}

/** one branch is chosen: what the other one does with the order (Br-Orders-One) */
function OtherBranch({ order }: { order: Order }) {
  const { showBranch, branchId } = useBranchScope()
  const branches = useBranches().data
  if (showBranch || order.branch_id === order.production_branch_id) return null
  const makes = order.branch_id === branchId
  return <div className="truncate text-xs leading-4 text-muted-foreground">{`${makes ? 'виготовляє' : 'видає'} ${branches?.find((b) => b.id === (makes ? order.production_branch_id : order.branch_id))?.name ?? ''}`}</div>
}

export function DeliveryCell({ order }: { order: Order }) {
  return (
    <>
      <Delivery order={order} />
      <OtherBranch order={order} />
    </>
  )
}

function Delivery({ order }: { order: Order }) {
  const d = order.delivery
  if (d.type === 'pickup') return <span className="text-muted-foreground">Самовивіз</span>
  if (d.type === 'taxi')
    return (
      <>
        <span className="text-muted-foreground">Таксі</span>
        <div className="truncate text-xs leading-4 text-muted-foreground">{d.point}</div>
      </>
    )
  const where = [d.city, d.point].filter(Boolean).join(', ')
  return d.ttn ? (
    <>
      <span className="mono text-[13px]">{d.ttn}</span>
      <div className="truncate text-xs leading-4 text-muted-foreground">НП · {where}</div>
    </>
  ) : (
    <>
      <span className="text-muted-foreground">ТТН не створено</span>
      <div className="truncate text-xs leading-4 text-muted-foreground">{where}</div>
    </>
  )
}

export function SumCell({ order }: { order: Order }) {
  return <span className="num whitespace-nowrap">{formatMoney(order.total_price)}</span>
}

export function StatusCell({ order }: { order: Order }) {
  return <StatusBadge status={order.status} />
}

export function ChannelCell({ order }: { order: Order }) {
  return <span>{CHANNEL_LABEL[order.channel]}</span>
}
