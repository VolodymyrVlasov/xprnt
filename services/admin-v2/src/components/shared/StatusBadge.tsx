import { ORDER_STATUS_CLASS, ORDER_STATUS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'
import type { OrderStatus } from '@/types'

export function StatusBadge({ status, className }: { status: OrderStatus; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-[22px] flex-none items-center gap-1.5 rounded-sm px-2 text-xs font-medium whitespace-nowrap',
        ORDER_STATUS_CLASS[status],
        className,
      )}
    >
      <span className="size-1.5 flex-none rounded-full bg-current" />
      {ORDER_STATUS_LABEL[status]}
    </span>
  )
}

/** Neutral counter badge (b-neutral) */
export function CountBadge({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'num inline-flex h-[22px] flex-none items-center rounded-sm bg-secondary px-2 text-xs font-medium text-secondary-foreground',
        className,
      )}
    >
      {children}
    </span>
  )
}
