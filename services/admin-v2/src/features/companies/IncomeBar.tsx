import { formatInt } from '@/lib/format'
import { cn } from '@/lib/utils'

import { limitState } from './model'

/** Income of the year against the limit of the tax group. */
export function IncomeBar({ income, limit }: { income: number; limit: number | null }) {
  const share = limit ? income / limit : 0
  const state = limitState(income, limit)
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="num truncate">
        {formatInt(Math.round(income))}
        <span className="text-muted-foreground">{limit ? ` з ${formatInt(limit)} ₴` : ' ₴ · без ліміту'}</span>
      </span>
      {limit !== null && (
        <span role="img" aria-label={`${Math.round(share * 100)} % ліміту`} className="h-1.5 overflow-hidden rounded-full bg-muted">
          <i className={cn('block h-full rounded-full', state === 'over' ? 'bg-destructive' : state === 'near' ? 'bg-warning' : 'bg-primary')} style={{ width: `${Math.min(100, share * 100)}%` }} />
        </span>
      )}
      {limit !== null && (
        <span className={cn('num truncate text-xs leading-4', state === 'over' ? 'text-destructive' : state === 'near' ? 'text-warning' : 'text-muted-foreground')}>
          {state === 'over' ? 'Перевищено на' : 'Лишилось'} {formatInt(Math.abs(Math.round(limit - income)))} ₴
        </span>
      )}
    </span>
  )
}
