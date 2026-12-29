import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Pause, Printer, Send, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { useCurrentUser } from '@/features/auth/authStore'
import { openPrint } from '@/features/print-forms/api'
import { api, ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'

import { channelLabel, eventLabel, isDoc, leftText, type OutboxAction, type OutboxItem } from './outbox'

const TOAST = 'auto-messages'
/** more than this are shown as short rows, with one button for all */
const FULL = 2

/** Automatic messages and documents before they go (Auto-Message, Doc-Offer): 30 seconds to cancel or hold, on any page */
export function AutoMessages() {
  const user = useCurrentUser()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const key = ['outbox', user.id]
  // stands in for a WebSocket
  const { data, dataUpdatedAt } = useQuery({ queryKey: key, queryFn: ({ signal }) => api.get<OutboxItem[]>('/outbox', undefined, signal), refetchInterval: 3000 })
  const [hidden, setHidden] = useState<string[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const items = (data ?? []).filter((x) => !hidden.includes(x.id))

  // what has gone is in the history of the order and in the conversation
  const waiting = useRef(0)
  useEffect(() => {
    if (!data) return
    const n = data.filter((x) => x.state !== 'sent').length
    if (n < waiting.current) {
      void qc.invalidateQueries({ queryKey: ['orders', 'history'] })
      void qc.invalidateQueries({ queryKey: ['chats'] })
    }
    waiting.current = n
  }, [data, qc])

  const act = async (ids: string[], action: OutboxAction) => {
    setBusy(true)
    try {
      await qc.cancelQueries({ queryKey: key })
      const r = await api.post<{ late: string[]; items: OutboxItem[] }>('/outbox', { ids, action })
      qc.setQueryData(key, r.items)
      if (r.late.length && action !== 'send') toast.warning('Уже надіслано', { description: r.late.join(', ') })
    } catch (e) {
      toast.error(action === 'send' ? 'Не надіслано' : 'Не скасовано', { description: e instanceof ApiError ? e.detail : undefined })
    } finally {
      setBusy(false)
    }
  }

  // one toast for all of them: it stands in the common stack and is drawn again with every change
  useEffect(() => {
    if (!items.length) {
      toast.dismiss(TOAST)
      return
    }
    toast.custom(() => <Card items={items} at={dataUpdatedAt} open={open} busy={busy} onOpen={(id) => setOpen(id === open ? null : id)} onAct={(ids, a) => void act(ids, a)} onHide={(id) => setHidden((h) => [...h, id])} onOrder={(n) => void navigate(`/orders/${encodeURIComponent(n)}`)} />, { id: TOAST, duration: Infinity, dismissible: false })
  })
  useEffect(() => () => void toast.dismiss(TOAST), [])
  return null
}

interface CardProps {
  items: OutboxItem[]
  at: number
  open: string | null
  busy: boolean
  onOpen: (id: string) => void
  onAct: (ids: string[], action: OutboxAction) => void
  onHide: (id: string) => void
  /** the toasts are drawn outside of the router: no links here */
  onOrder: (number: string) => void
}
function Card({ items, at, open, busy, onOpen, onAct, onHide, onOrder }: CardProps) {
  const short = items.length > FULL
  const live = items.filter((x) => x.state !== 'sent' && x.state !== 'print').map((x) => x.id)
  const title = items.some((x) => isDoc(x.event)) ? 'Повідомлення й документи' : 'Повідомлення клієнтам'
  return (
    <section aria-label={title} className="flex w-[380px] flex-col rounded-md border bg-popover text-sm text-popover-foreground shadow-lg phone:w-full">
      {short && (
        <div className="flex items-center justify-between border-b px-4 py-2">
          <b className="font-medium">{title} · {items.length}</b>
          {live.length > 0 && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => onAct(live, 'cancel')}>
              Скасувати всі
            </Button>
          )}
        </div>
      )}
      <ul className="m-0 flex max-h-[320px] list-none flex-col divide-y overflow-auto p-0">
        {items.map((x) => (
          <li key={x.id} className={cn('flex gap-2 px-4', short ? 'items-center py-1.5' : 'flex-col py-3')}>
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">
                  <button type="button" onClick={() => onOrder(x.order)} className="num m-0 cursor-pointer border-0 bg-transparent p-0 font-medium text-primary hover:underline">
                    {x.order}
                  </button>{' '}
                  · {eventLabel(x.event)}
                </div>
                <div className="truncate text-[13px] text-muted-foreground">
                  {x.state === 'print' ? x.client : `${channelLabel(x.channel)} · ${x.client}`}
                </div>
              </div>
              <State item={x} at={at} />
              {!short && x.state === 'morning' && (
                <Button variant="ghost" size="icon-xs" aria-label="Закрити" title="Закрити" onClick={() => onHide(x.id)}>
                  <X />
                </Button>
              )}
            </div>
            {!short && x.state !== 'sent' && isDoc(x.event) && <div className="num text-[13px]">{x.text}</div>}
            {!short && x.state !== 'sent' && !isDoc(x.event) && (
              <button type="button" aria-expanded={open === x.id} title={open === x.id ? 'Згорнути текст' : 'Показати текст'} onClick={() => onOpen(x.id)} className={cn('m-0 cursor-pointer border-0 bg-transparent p-0 text-left text-[13px] break-words whitespace-pre-wrap', open !== x.id && 'line-clamp-2')}>
                {open === x.id ? x.text : x.text.replace(/\s+/g, ' ')}
              </button>
            )}
            {x.state !== 'sent' && <Actions item={x} short={short} busy={busy} onAct={(a) => onAct([x.id], a)} />}
          </li>
        ))}
      </ul>
    </section>
  )
}

function State({ item, at }: { item: OutboxItem; at: number }) {
  const [now, setNow] = useState(() => Date.now())
  const counting = item.state === 'count'
  useEffect(() => {
    if (!counting) return
    const t = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(t)
  }, [counting])
  if (item.state === 'sent')
    return (
      <span role="status" className="flex flex-none items-center gap-1 text-[13px] text-success">
        <Check className="size-4" /> Надіслано
      </span>
    )
  if (item.state === 'print') return <span className="flex-none text-[13px] text-muted-foreground">до друку</span>
  if (item.state === 'paused') return <span className="flex-none text-[13px] text-warning">На паузі</span>
  if (item.state === 'morning') return <span className="num flex-none text-[13px] text-muted-foreground">о {item.from}</span>
  return (
    <span role="timer" title="Надішлеться через" className="num flex-none font-medium">
      {leftText(item.left - Math.max(0, now - at))}
    </span>
  )
}

function Actions({ item, short, busy, onAct }: { item: OutboxItem; short: boolean; busy: boolean; onAct: (a: OutboxAction) => void }) {
  const counting = item.state === 'count'
  const { event, order } = item
  if (item.state === 'print' && isDoc(event)) {
    const print = () => openPrint({ type: 'orders', form: event, refs: [order] })
    return short ? (
      <div className="flex flex-none gap-1">
        <Button variant="ghost" size="icon-sm" aria-label={`Друкувати ${order}`} title="Друкувати" onClick={print}>
          <Printer />
        </Button>
        <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`Без друку ${order}`} title="Без друку" onClick={() => onAct('cancel')}>
          <X />
        </Button>
      </div>
    ) : (
      <div className="flex gap-2">
        <Button size="sm" onClick={print}>
          <Printer />
          Друкувати
        </Button>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => onAct('cancel')}>
          Без друку
        </Button>
      </div>
    )
  }
  if (short)
    return (
      <div className="flex flex-none gap-1">
        <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`Скасувати ${item.order}`} title="Скасувати" onClick={() => onAct('cancel')}>
          <X />
        </Button>
        <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`${counting ? 'Пауза' : 'Надіслати зараз'} ${item.order}`} title={counting ? 'Пауза' : 'Надіслати зараз'} onClick={() => onAct(counting ? 'pause' : 'send')}>
          {counting ? <Pause /> : <Send />}
        </Button>
      </div>
    )
  return (
    <div className="flex gap-2">
      {!counting && (
        <Button size="sm" disabled={busy} onClick={() => onAct('send')}>
          Надіслати зараз
        </Button>
      )}
      <Button variant="outline" size="sm" disabled={busy} onClick={() => onAct('cancel')}>
        Скасувати
      </Button>
      {counting && (
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => onAct('pause')}>
          Пауза
        </Button>
      )}
    </div>
  )
}
