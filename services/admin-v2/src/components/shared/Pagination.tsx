import { ChevronLeft, ChevronRight } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** ‹ 1 2 3 … N › — journal pagination (no page-size selector, logic/05). */
export function Pagination({ page, last, onPage, disabled }: { page: number; last: number; onPage: (p: number) => void; disabled?: boolean }) {
  const pages: Array<number | '…'> = []
  const push = (x: number | '…') => pages[pages.length - 1] !== x && pages.push(x)
  for (let i = 1; i <= last; i++) {
    if (i === 1 || i === last || Math.abs(i - page) <= 1 || (page <= 3 && i <= 3)) push(i)
    else push('…')
  }
  return (
    <div className="flex items-center gap-1">
      <Button variant="outline" size="icon-sm" aria-label="Попередня сторінка" disabled={disabled || page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft />
      </Button>
      {!disabled &&
        pages.map((x, i) =>
          x === '…' ? (
            <span key={`e${i}`} className="px-1 text-muted-foreground">
              …
            </span>
          ) : (
            <Button
              key={x}
              variant="ghost"
              size="sm"
              aria-current={x === page ? 'page' : undefined}
              onClick={() => onPage(x)}
              className={cn('num min-w-8 px-2', x === page && 'bg-secondary text-secondary-foreground')}
            >
              {x}
            </Button>
          ),
        )}
      <Button variant="outline" size="icon-sm" aria-label="Наступна сторінка" disabled={disabled || page >= last} onClick={() => onPage(page + 1)}>
        <ChevronRight />
      </Button>
    </div>
  )
}
