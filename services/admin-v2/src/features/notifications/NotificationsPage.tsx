import { format } from 'date-fns'
import { uk } from 'date-fns/locale'
import { ArrowRight, CalendarDays, ClipboardList, LoaderCircle, Search, SendHorizontal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'

import { Avatar } from '@/components/order/requisites/parts'
import { Segmented } from '@/components/shared/Segmented'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { useCurrentUser } from '@/features/auth/authStore'
import { useDocWrites } from '@/features/order-doc/api'
import { useOrderDoc } from '@/features/order-doc/api'
import { cn } from '@/lib/utils'

import { useMarkRead, useThread, useThreads } from './api'
import { shortWhen } from './meta'

type Tab = 'all' | 'mentions' | 'mine' | 'new'

/**
 * «Сповіщення» (/notifications, Notif-Page) as a messenger: one thread per order with events for me;
 * opening a thread marks it read; a message here is an order comment.
 */
export function NotificationsPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState<Tab>('all')
  const [q, setQ] = useState('')
  const threads = useThreads(tab, q)
  const active = params.get('order') ?? threads.data?.[0]?.order ?? null
  const markRead = useMarkRead()
  const unread = threads.data?.find((t) => t.order === active)?.unread ?? 0
  useEffect(() => {
    if (active && unread > 0) void markRead({ order: active })
  }, [active, unread, markRead])

  return (
    <section className="grid min-h-0 flex-1 grid-cols-[360px_minmax(0,1fr)] overflow-hidden rounded-lg border bg-card">
      <div className="flex min-h-0 flex-col border-r">
        <div className="flex flex-col gap-2.5 border-b p-3">
          <label className="flex h-10 items-center gap-2 rounded-md border border-input-soft px-3">
            <Search className="size-4 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Пошук по чатах" aria-label="Пошук по чатах" className="min-w-0 flex-1 border-none bg-transparent text-sm outline-none" />
          </label>
          <Segmented<Tab>
            ariaLabel="Чати"
            value={tab}
            onChange={setTab}
            className="w-full [&>button]:flex-1 [&>button]:justify-center"
            options={[
              { value: 'all', label: 'Усі' },
              { value: 'mentions', label: 'Згадки' },
              { value: 'mine', label: 'Мені' },
              { value: 'new', label: 'Нові' },
            ]}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {(threads.data ?? []).map((t) => (
            <button
              key={t.order}
              type="button"
              onClick={() => setParams({ order: t.order })}
              className={cn('flex w-full cursor-pointer items-start gap-3 border-x-0 border-t-0 border-b bg-transparent px-3 py-3 text-left hover:bg-accent/60', active === t.order && 'bg-accent shadow-[inset_3px_0_0_var(--primary)]')}
            >
              <span className="grid size-8 flex-none place-items-center rounded-md border text-muted-foreground">
                <ClipboardList className="size-4" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-baseline gap-2">
                  <span className="mono text-[13px]">{t.order}</span>
                  <span className="truncate text-xs text-muted-foreground">{t.customer}</span>
                  <span className="num ml-auto flex-none text-xs text-muted-foreground">{shortWhen(t.last_at)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className={cn('truncate text-[13px]', t.unread ? 'font-semibold' : 'text-muted-foreground')}>{t.last_text}</span>
                  {t.unread > 0 && <span className="num ml-auto grid h-[18px] min-w-[18px] flex-none place-items-center rounded-sm bg-primary px-1 text-[11px] text-primary-foreground">{t.unread}</span>}
                </span>
              </span>
            </button>
          ))}
          {threads.data && threads.data.length === 0 && <span className="block px-4 py-8 text-center text-[13px] text-muted-foreground">Чатів немає</span>}
        </div>
      </div>
      {active ? <Thread order={active} onOpen={() => navigate(`/orders/${active}`)} /> : <div />}
    </section>
  )
}

function Thread({ order, onOpen }: { order: string; onOpen: () => void }) {
  const user = useCurrentUser()
  const me = `${user.name} ${user.lastname ?? ''}`.trim()
  const doc = useOrderDoc(order)
  const msgs = useThread(order)
  const writes = useDocWrites(order)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [msgs.data])

  const send = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    try {
      await writes.comment(text)
      setText('')
      await msgs.refetch()
    } finally {
      setBusy(false)
    }
  }

  const days = new Map<string, NonNullable<typeof msgs.data>>()
  for (const m of msgs.data ?? []) {
    const k = format(new Date(m.at), 'yyyy-MM-dd')
    days.set(k, [...(days.get(k) ?? []), m])
  }
  return (
    <div className="flex min-h-0 flex-col">
      <header className="flex h-14 flex-none items-center gap-3 border-b px-5">
        <span className="mono">{order}</span>
        {doc.data && <StatusBadge status={doc.data.status} />}
        <span className="truncate text-[13px] text-muted-foreground">{doc.data?.customer_name}</span>
        {doc.data?.finish_at && (
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <CalendarDays className="size-3.5" />
            дедлайн {format(new Date(doc.data.finish_at), 'dd.MM.yyyy')}
          </span>
        )}
        <Button variant="outline" size="sm" className="ml-auto" onClick={onOpen}>
          Відкрити замовлення
          <ArrowRight />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-5 py-4">
        {[...days.entries()].map(([day, ms]) => (
          <div key={day} className="flex flex-col gap-3">
            <span className="border-b pb-1.5 text-center text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">{format(new Date(day), 'EEEE, dd.MM.yyyy', { locale: uk }).replace(/^\S+/, (w) => (format(new Date(day), 'yyyy-MM-dd') === format(new Date(), 'yyyy-MM-dd') ? 'Сьогодні' : w))}</span>
            {ms.map((m) =>
              m.kind === 'system' ? (
                <span key={m.id} className="mx-auto rounded-full border px-3 py-1 text-xs text-muted-foreground">
                  {m.text} · <span className="num">{format(new Date(m.at), 'HH:mm')}</span>
                </span>
              ) : m.author === me ? (
                <div key={m.id} className="flex max-w-[75%] flex-col items-end gap-1 self-end">
                  <span className="num text-xs text-muted-foreground">{format(new Date(m.at), 'HH:mm')}</span>
                  <span className="rounded-lg bg-primary px-3 py-2 text-[13px] text-primary-foreground">{m.text}</span>
                </div>
              ) : (
                <div key={m.id} className="flex max-w-[75%] gap-2">
                  <Avatar name={m.author} />
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground">
                      {m.author}
                      {m.role && ` · ${m.role}`} · <span className="num">{format(new Date(m.at), 'HH:mm')}</span>
                    </span>
                    <span className="rounded-lg bg-muted px-3 py-2 text-[13px] leading-5">
                      {m.text.split(/(@\S+)/u).map((p, i) =>
                        p.startsWith('@') ? (
                          <mark key={i} className="rounded-sm bg-warning-soft px-0.5 text-foreground">
                            {p}
                          </mark>
                        ) : (
                          p
                        ),
                      )}
                    </span>
                  </div>
                </div>
              ),
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="flex flex-none items-end gap-2 border-t p-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send()
            }
          }}
          rows={2}
          placeholder="Повідомлення… @ — згадати колегу"
          aria-label="Повідомлення"
          className="min-h-11 flex-1 resize-y rounded-md border border-input-soft bg-background px-3.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
        <Button onClick={() => void send()} disabled={!text.trim() || busy}>
          {busy ? <LoaderCircle className="animate-spin" /> : <SendHorizontal />}
          Надіслати
        </Button>
      </div>
    </div>
  )
}
