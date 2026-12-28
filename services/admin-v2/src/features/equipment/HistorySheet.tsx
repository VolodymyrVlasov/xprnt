import { format } from 'date-fns'
import { uk } from 'date-fns/locale'
import { ArrowRightLeft, Check, CircleAlert, History, X } from 'lucide-react'
import { Link } from 'react-router'

import { Avatar } from '@/components/order/requisites/parts'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useEvents } from './api'
import type { EquipmentEvent } from './types'

/**
 * «Хронологія змін» of a machine — no board; a right Sheet styled like the order history feed:
 * day headers, time · author · event text, photos, repair cost, link to the order and its item.
 */
export function HistorySheet({ machine, onClose, showCost }: { machine: { id: string; name: string } | null; onClose: () => void; showCost: boolean }) {
  const q = useEvents(machine?.id ?? null)
  const days = new Map<string, EquipmentEvent[]>()
  for (const e of q.data ?? []) {
    const k = format(new Date(e.at), 'yyyy-MM-dd')
    days.set(k, [...(days.get(k) ?? []), e])
  }
  return (
    <Sheet open={machine !== null} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" showCloseButton={false} className="w-[480px] gap-0 p-0 sm:max-w-[480px]">
        <div className="flex h-14 flex-none items-center gap-2 border-b pr-3 pl-5">
          <div className="flex min-w-0 flex-1 flex-col">
            <SheetDescription className="truncate text-xs leading-[14px]">{machine?.name}</SheetDescription>
            <SheetTitle className="text-[15px] leading-5">Хронологія змін</SheetTitle>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Закрити панель" onClick={onClose}>
            <X />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5">
          {!q.data && !q.isError && (
            <div className="flex flex-col gap-3 py-4">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          )}
          {q.isError && <StateBlock tone="error" icon={<CircleAlert />} title="Не вдалося завантажити хронологію" />}
          {q.data?.length === 0 && <StateBlock icon={<History />} title="Подій ще немає" />}
          {[...days.entries()].map(([day, evs]) => (
            <section key={day}>
              <h3 className="sticky top-0 z-[1] -mx-5 m-0 bg-background px-5 pt-4 pb-2 text-xs font-semibold text-muted-foreground">{format(new Date(day), 'd MMMM yyyy', { locale: uk })}</h3>
              {evs.map((e) => (
                <EventRow key={e.id} e={e} showCost={showCost} />
              ))}
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function EventRow({ e, showCost }: { e: EquipmentEvent; showCost: boolean }) {
  const breakdown = e.type === 'breakdown'
  const moved = e.type === 'moved'
  return (
    <div className="flex items-start gap-3 border-b py-3 last:border-b-0">
      <span className="num w-11 flex-none pt-0.5 text-[13px] text-muted-foreground">{format(new Date(e.at), 'HH:mm')}</span>
      <Avatar name={e.author} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-[13px]">
        <span className="flex flex-wrap items-center gap-2">
          <span className={cn('inline-flex h-5 items-center gap-1 rounded-sm px-1.5 text-xs font-medium', moved ? 'bg-info-soft text-info' : breakdown ? 'bg-destructive-soft text-destructive' : 'bg-success-soft text-success')}>
            {moved ? <ArrowRightLeft className="size-3" /> : breakdown ? <CircleAlert className="size-3" /> : <Check className="size-3" />}
            {moved ? 'Інша філія' : breakdown ? 'Поломка' : 'Повернення в роботу'}
          </span>
          <b className="font-semibold">{e.author}</b>
        </span>
        <span className="whitespace-pre-line">{e.comment}</span>
        {e.photos.length > 0 && (
          <span className="flex flex-wrap gap-1.5">
            {e.photos.map((p) => (
              <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="block h-12 w-16 overflow-hidden rounded-md border bg-muted" title={p.name}>
                <img src={p.url} alt={p.name} className="size-full object-cover" />
              </a>
            ))}
          </span>
        )}
        {e.type === 'restored' && showCost && e.repairCost !== undefined && (
          <span className="num text-muted-foreground">
            Вартість ремонту: {e.currency === 'UAH' || !e.currency ? formatMoney(e.repairCost) : `${e.repairCost.toLocaleString('uk-UA')} ${e.currency} · ${formatMoney(e.repairCostUah ?? 0)}`}
          </span>
        )}
        {e.orderNumber && (
          <Link to={`/orders/${encodeURIComponent(e.orderNumber)}`} className="mono text-primary no-underline hover:underline">
            {e.orderNumber}
            {e.orderItemName && <span className="font-sans"> · {e.orderItemName}</span>}
          </Link>
        )}
      </div>
    </div>
  )
}
