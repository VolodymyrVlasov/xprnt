import { formatInt } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Income of the year against the limit of the tax group. */
export function IncomeBar({ income, limit }: { income: number; limit: number | null }) {
  const share = limit ? income / limit : 0
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="num truncate">
        {formatInt(Math.round(income))}
        <span className="text-muted-foreground">{limit ? ` з ${formatInt(limit)} ₴` : ' ₴ · без ліміту'}</span>
      </span>
      {limit !== null && (
        <span role="img" aria-label={`${Math.round(share * 100)} % ліміту`} className="h-1.5 overflow-hidden rounded-full bg-muted">
          <i className={cn('block h-full rounded-full', share >= 1 ? 'bg-destructive' : share >= 0.8 ? 'bg-warning' : 'bg-primary')} style={{ width: `${Math.min(100, share * 100)}%` }} />
        </span>
      )}
    </span>
  )
}
