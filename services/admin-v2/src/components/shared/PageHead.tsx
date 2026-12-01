import { cn } from '@/lib/utils'

/**
 * Page actions row under the header. Main action is always the leftmost button
 * (layout rule from logic/02-layout.md); pages pass it via `actions`.
 */
export function PageHead({ title, actions, className }: { title?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-end justify-between gap-4', className)}>
      <div className="flex min-w-0 flex-col gap-2">{title}</div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  )
}
