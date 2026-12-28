import { format } from 'date-fns'
import { uk } from 'date-fns/locale'
import { ArrowRight, ChevronLeft, CircleAlert, FileCheck2, Globe, LayoutGrid, Printer } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { Avatar } from '@/components/order/requisites/parts'
import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { HistoryGroup, OrderEvent } from '@/types/orderDoc'

import { useOrderHistory } from './api'

const FILTERS: Array<{ value: 'all' | HistoryGroup; label: string }> = [
  { value: 'all', label: 'Усі' },
  { value: 'status', label: 'Стан' },
  { value: 'payment', label: 'Оплата' },
  { value: 'documents', label: 'Документи' },
  { value: 'production', label: 'Виробництво' },
  { value: 'comments', label: 'Коментарі' },
  { value: 'delivery', label: 'Доставка' },
]

const duration = (min: number) => {
  const d = Math.floor(min / 1440)
  const h = Math.floor((min % 1440) / 60)
  const m = min % 60
  return [d && `${d} дн.`, h && `${h} год`, `${m} хв`].filter(Boolean).join(' ')
}

/**
 * «Хронологія змін» (/orders/:id/history, Order-History): summary card, event-type segments, a feed with
 * sticky day headers — start → actions → finish («Триває…» while running); automated systems as log lines.
 */
export function HistoryPage() {
  const { id = '' } = useParams()
  const ref = decodeURIComponent(id)
  const navigate = useNavigate()
  const [filter, setFilter] = useState<'all' | HistoryGroup>('all')
  const q = useOrderHistory(ref, filter === 'all' ? [] : [filter])
  const feed = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (q.data?.finish.type === 'running') feed.current?.scrollTo({ top: feed.current.scrollHeight })
  }, [q.data])

  const h = q.data
  if (q.isError)
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title={`Замовлення ${ref} не знайдено`} />
      </section>
    )
  const days = new Map<string, OrderEvent[]>()
  for (const e of h?.events ?? []) {
    const k = format(new Date(e.at), 'yyyy-MM-dd')
    days.set(k, [...(days.get(k) ?? []), e])
  }

  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-4">
        <Button variant="ghost" onClick={() => navigate(`/orders/${ref}`)}>
          <ChevronLeft />
          {ref}
        </Button>
        <Segmented ariaLabel="Типи подій" value={filter} onChange={setFilter} options={FILTERS} />
        <Button variant="outline" className="ml-auto" onClick={() => window.print()}>
          <Printer />
          Друк у PDF
        </Button>
      </div>

      <section className="grid flex-none grid-cols-4 gap-6 phone:grid-cols-2 phone:gap-3 phone:px-3 rounded-lg border bg-card px-5 py-4">
        {h ? (
          <>
            <Cell label="Створення">
              {h.origin.type === 'client' ? <Globe className="mr-1 inline size-4 align-[-2px]" /> : null}
              {h.origin.type === 'client' ? `Клієнтом на ${h.origin.channel === 'сайт' ? 'сайті' : h.origin.channel}` : `Менеджером · ${h.origin.channel}`} · {h.origin.author}
            </Cell>
            <Cell label="Завершення">
              {h.finish.type === 'running' ? 'Триває…' : `${h.finish.type === 'issue' ? 'Видано клієнту' : 'Відвантажено на доставку'}${h.finish.at ? ` · ${format(new Date(h.finish.at), 'dd.MM HH:mm')}` : ''}`}
            </Cell>
            <Cell label="Тривалість">{duration(h.duration_min)}</Cell>
            <Cell label="Поточний стан">
              <StatusBadge status={h.finish.status} />
            </Cell>
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-10" />)
        )}
      </section>

      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
        <div ref={feed} className="min-h-0 flex-1 overflow-auto px-5 pb-4">
          {!h && Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="my-3 h-12" />)}
          {[...days.entries()].map(([day, events]) => (
            <div key={day}>
              <div className="sticky top-0 z-[1] border-b bg-card pt-4 pb-2 text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                {format(new Date(day), 'dd.MM.yyyy, EEEE', { locale: uk })}
              </div>
              {events.map((e) => (
                <EventRow key={e.id} e={e} />
              ))}
            </div>
          ))}
          {h?.finish.type === 'running' && (
            <div className="flex items-center gap-3 py-3 text-[13px] text-muted-foreground">
              <span className="w-12" />
              Триває… поточний стан <StatusBadge status={h.finish.status} />
            </div>
          )}
        </div>
      </section>
    </>
  )
}

function Cell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs leading-4 text-muted-foreground">{label}</span>
      <span className="font-medium">{children}</span>
    </div>
  )
}

function EventRow({ e }: { e: OrderEvent }) {
  const time = <span className="num w-12 flex-none pt-0.5 text-[13px] text-muted-foreground">{format(new Date(e.at), 'HH:mm')}</span>
  if (e.system)
    return (
      <div className="flex items-center gap-3 border-b py-2.5 last:border-b-0">
        {time}
        <span className="grid size-8 flex-none place-items-center rounded-md border text-muted-foreground">{e.author === 'Імпозинг' ? <LayoutGrid className="size-4" /> : <FileCheck2 className="size-4" />}</span>
        <span className="mono min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{e.text}</span>
        {e.link && (
          <Link to={e.link} className="flex flex-none items-center gap-1 text-[13px] no-underline hover:underline">
            {e.author === 'Імпозинг' ? 'Звіт імпозингу' : 'Звіт префлайту'}
            <ArrowRight className="size-3.5" />
          </Link>
        )}
      </div>
    )
  return (
    <div className={cn('-mx-5 flex items-start gap-3 border-b px-5 py-3 last:border-b-0', e.group === 'origin' && 'bg-muted/60')}>
      {time}
      <Avatar name={e.author} />
      <div className="flex min-w-0 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2 text-[13px]">
          {e.group === 'origin' && <span className="rounded-sm bg-primary px-1.5 py-0.5 text-xs font-medium text-primary-foreground">Початок</span>}
          {e.group === 'finish' && <span className="rounded-sm bg-success px-1.5 py-0.5 text-xs font-medium text-white">Завершення</span>}
          <b className="font-semibold">{e.author}</b>
          {e.role && <span className="text-xs text-muted-foreground">{e.role}</span>}
        </span>
        {e.text && (
          <span className="flex flex-wrap items-center gap-2 text-[13px]">
            {e.text}
            {e.group === 'origin' && e.to && <StatusBadge status={e.to} />}
          </span>
        )}
        {e.from && e.to && e.group !== 'origin' && (
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={e.from} />
            <ArrowRight className="size-3.5 text-muted-foreground" />
            <StatusBadge status={e.to} />
            {e.skipped && <span className="text-xs text-muted-foreground">пропущено: {e.skipped.length}</span>}
          </span>
        )}
        {e.old !== undefined && e.new !== undefined && (
          <span className="text-[13px]">
            <s className="text-muted-foreground">{e.old}</s> → {e.new}
          </span>
        )}
        {e.old === undefined && e.new && <span className="text-xs text-muted-foreground">{e.new}</span>}
      </div>
    </div>
  )
}
