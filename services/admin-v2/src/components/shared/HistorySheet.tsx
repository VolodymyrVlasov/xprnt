import { format } from 'date-fns'

import { Avatar } from '@/components/order/requisites/parts'
import { HistoryPanel } from '@/components/shared/HistoryPanel'

export interface HistoryEvent {
  id: string
  at: string
  author: string
  text: string
  sub?: string
}

/** «Хронологія змін» of a document: time · author · event */
export function HistorySheet({ open, context, events, failed, onClose }: { open: boolean; context: string | null; events: HistoryEvent[] | undefined; failed: boolean; onClose: () => void }) {
  return (
    <HistoryPanel open={open} onClose={onClose} name={context ?? undefined} events={events} failed={failed}>
      {(e) => (
        <div className="flex items-start gap-3 border-b py-3 last:border-b-0">
          <span className="num w-11 flex-none pt-1.5 text-[13px] text-muted-foreground">{format(new Date(e.at), 'HH:mm')}</span>
          <Avatar name={e.author} />
          <div className="flex min-w-0 flex-1 flex-col text-[13px]" title={e.author}>
            <span className="num pt-1.5">{e.text}</span>
            {e.sub && <span className="num text-xs text-muted-foreground">{e.sub}</span>}
          </div>
        </div>
      )}
    </HistoryPanel>
  )
}
