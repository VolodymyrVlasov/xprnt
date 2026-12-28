import { format } from 'date-fns'
import { uk } from 'date-fns/locale'
import { CircleAlert, History, X } from 'lucide-react'

import { Avatar } from '@/components/order/requisites/parts'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'

export interface HistoryEvent {
  id: string
  at: string
  author: string
  text: string
  sub?: string
}

/** «Хронологія змін» of a document: days, time · author · event */
export function HistorySheet({ open, context, events, failed, onClose }: { open: boolean; context: string | null; events: HistoryEvent[] | undefined; failed: boolean; onClose: () => void }) {
  const days = new Map<string, HistoryEvent[]>()
  for (const e of events ?? []) {
    const k = format(new Date(e.at), 'yyyy-MM-dd')
    days.set(k, [...(days.get(k) ?? []), e])
  }
  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" showCloseButton={false} className="w-[480px] gap-0 p-0 sm:max-w-[480px]">
        <div className="flex h-14 flex-none items-center gap-2 border-b pr-3 pl-5">
          <div className="flex min-w-0 flex-1 flex-col">
            <SheetDescription className="truncate text-xs leading-[14px]">{context}</SheetDescription>
            <SheetTitle className="text-[15px] leading-5">Хронологія змін</SheetTitle>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Закрити панель" onClick={onClose}>
            <X />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5">
          {!events && !failed && <Skeleton className="my-4 h-14 w-full" />}
          {failed && <StateBlock tone="error" icon={<CircleAlert />} title="Не вдалося завантажити хронологію" />}
          {events?.length === 0 && <StateBlock icon={<History />} title="Подій ще немає" />}
          {[...days].map(([day, list]) => (
            <section key={day}>
              <h3 className="sticky top-0 z-[1] -mx-5 m-0 bg-background px-5 pt-4 pb-2 text-xs font-semibold text-muted-foreground">{format(new Date(day), 'd MMMM yyyy', { locale: uk })}</h3>
              {list.map((e) => (
                <div key={e.id} className="flex items-start gap-3 border-b py-3 last:border-b-0">
                  <span className="num w-11 flex-none pt-1.5 text-[13px] text-muted-foreground">{format(new Date(e.at), 'HH:mm')}</span>
                  <Avatar name={e.author} />
                  <div className="flex min-w-0 flex-1 flex-col text-[13px]" title={e.author}>
                    <span className="num pt-1.5">{e.text}</span>
                    {e.sub && <span className="num text-xs text-muted-foreground">{e.sub}</span>}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}
