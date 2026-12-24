import { cn } from '@/lib/utils'

import { STATUS_LABEL } from './labels'
import type { ProductStatus } from './types'

const STATUS_BADGE: Record<ProductStatus, string> = {
  enabled: 'bg-success/14 text-success',
  draft: 'border bg-background text-foreground',
  disabled: 'bg-muted text-muted-foreground',
}

export function StatusPill({ s }: { s: ProductStatus }) {
  return <span className={cn('inline-flex h-[22px] items-center rounded-sm px-2 text-xs font-medium whitespace-nowrap', STATUS_BADGE[s])}>{STATUS_LABEL[s]}</span>
}
