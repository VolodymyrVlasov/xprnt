import { ChevronDown, LoaderCircle } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatInt, plural } from '@/lib/format'

/**
 * Bottom of a journal card (CHANGELOG 02.12 / 06.12): the record count on the left and
 * «Завантажити ще» on the right — the button disappears once everything is loaded.
 */
export function JournalFooter({
  total,
  forms,
  hasMore,
  loading,
  fetchingMore,
  onMore,
}: {
  total: number
  forms: [string, string, string]
  hasMore: boolean
  loading?: boolean
  fetchingMore?: boolean
  onMore: () => void
}) {
  return (
    <footer className="flex h-12 flex-none items-center justify-between gap-3 border-t px-4 phone:px-3 text-[13px] text-muted-foreground">
      {loading ? (
        <Skeleton className="h-3 w-28" />
      ) : (
        <span className="num min-w-0 truncate">
          {formatInt(total)} {plural(total, forms)}
        </span>
      )}
      {hasMore && !loading && (
        <Button variant="outline" size="sm" onClick={onMore} disabled={fetchingMore} aria-busy={fetchingMore || undefined}>
          {fetchingMore ? <LoaderCircle className="animate-spin" /> : <ChevronDown />}
          Завантажити ще
        </Button>
      )}
    </footer>
  )
}
