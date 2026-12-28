import { format } from 'date-fns'
import { ArrowRightLeft, Check, CircleAlert } from 'lucide-react'
import { Link } from 'react-router'

import { Avatar } from '@/components/order/requisites/parts'
import { HistoryPanel } from '@/components/shared/HistoryPanel'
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
  return (
    <HistoryPanel open={machine !== null} onClose={onClose} name={machine?.name} events={q.data} failed={q.isError}>
      {(e) => <EventRow e={e} showCost={showCost} />}
    </HistoryPanel>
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
