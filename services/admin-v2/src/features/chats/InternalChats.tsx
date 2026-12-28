import { ArrowRight, ClipboardList, LoaderCircle, SendHorizontal, UsersRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Avatar } from '@/components/order/requisites/parts'
import { Segmented } from '@/components/shared/Segmented'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { useDocWrites, useOrderDoc } from '@/features/order-doc/api'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'

import { type RoomFilter, useReadRoom, useRoom, useRooms, useSayInRoom } from './api'
import { Empty, Feed, SearchField, SystemLine, Unread } from './parts'
import type { ChatContext, ChatPerson } from './types'
import { bubble, hm, onEnter, rowClass, shortTime, textareaClass } from './view'

export function InternalChats({ ctx, active, onOpen }: { ctx: ChatContext; active: string | null; onOpen: (id: string) => void }) {
  const [tab, setTab] = useState<RoomFilter>('all')
  const [q, setQ] = useState('')
  const list = useRooms(tab, q.trim())
  const id = active ?? list.data?.[0]?.id ?? null
  const unread = list.data?.find((r) => r.id === id)?.unread ?? 0
  const read = useReadRoom().mutate
  useEffect(() => {
    if (id && unread > 0) read(id)
  }, [id, unread, read])
  return (
    <section className="grid min-h-0 flex-1 grid-cols-[340px_minmax(0,1fr)] overflow-hidden rounded-lg border bg-card">
      <div className="flex min-h-0 flex-col border-r">
        <div className="flex flex-none flex-col gap-2.5 border-b p-3">
          <SearchField value={q} onChange={setQ} />
          <Segmented<RoomFilter>
            ariaLabel="Розмови"
            value={tab}
            onChange={setTab}
            className="w-full [&>button]:flex-1 [&>button]:justify-center"
            options={[
              { value: 'all', label: 'Усі' },
              { value: 'mentions', label: 'Згадки' },
              { value: 'orders', label: 'Замовлення' },
              { value: 'people', label: 'Колеги' },
            ]}
          />
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-auto">
          {!list.data && !list.isError && <Skeleton className="m-3 h-40" />}
          {list.isError && <Empty>Не вдалося завантажити розмови</Empty>}
          {list.data?.map((r) => (
            <button key={r.id} type="button" aria-current={r.id === id || undefined} onClick={() => onOpen(r.id)} className={rowClass(r.id === id)}>
              {r.kind === 'direct' ? <Avatar name={r.title} /> : <span className="grid size-8 flex-none place-items-center rounded-md bg-muted text-muted-foreground">{r.kind === 'order' ? <ClipboardList className="size-4" /> : <UsersRound className="size-4" />}</span>}
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-baseline gap-2">
                  <span className={cn('truncate text-[13px]', r.kind === 'order' ? 'mono flex-none' : 'font-semibold')}>{r.title}</span>
                  <span className="truncate text-xs text-muted-foreground">{r.sub}</span>
                  <span className="num ml-auto flex-none text-xs text-muted-foreground">{shortTime(r.lastAt)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className={cn('truncate text-[13px]', r.unread ? 'font-medium' : 'text-muted-foreground')}>{r.lastText || 'Повідомлень ще немає'}</span>
                  <Unread n={r.unread} />
                </span>
              </span>
            </button>
          ))}
          {list.data?.length === 0 && <Empty>Розмов немає</Empty>}
        </div>
      </div>
      {!id ? <div className="flex">{list.data && <Empty>Розмов немає</Empty>}</div> : id.startsWith('order:') ? <OrderRoom key={id} id={id} number={id.slice(6)} people={ctx.people} /> : <Room key={id} id={id} people={ctx.people} />}
    </section>
  )
}

function OrderRoom({ id, number, people }: { id: string; number: string; people: ChatPerson[] }) {
  const navigate = useNavigate()
  const doc = useOrderDoc(number).data
  const writes = useDocWrites(number)
  return (
    // a message about an order is its comment
    <Talk id={id} people={people} say={(text) => writes.comment(text)}>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="mono text-sm">{number}</span>
        <span className="truncate text-xs text-muted-foreground">{[doc?.customer_name, doc?.finish_at && `до ${formatDate(doc.finish_at)}`].filter(Boolean).join(' · ')}</span>
      </div>
      {doc && <StatusBadge status={doc.status} />}
      <Button variant="outline" onClick={() => void navigate(`/orders/${number}`)}>
        <ArrowRight />
        Відкрити замовлення
      </Button>
    </Talk>
  )
}
function Room({ id, people }: { id: string; people: ChatPerson[] }) {
  const say = useSayInRoom(id)
  const title = useRoom(id).data?.title
  return (
    <Talk id={id} people={people} say={(text) => say.mutateAsync(text)}>
      <b className="truncate text-sm font-semibold">{title}</b>
    </Talk>
  )
}

function Talk({ id, people, say, children }: { id: string; people: ChatPerson[]; say: (text: string) => Promise<unknown>; children: React.ReactNode }) {
  const user = useCurrentUser()
  const me = `${user.name} ${user.lastname ?? ''}`.trim()
  const room = useRoom(id)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  // «@Ір» at the end of the text offers the colleagues
  const typed = /(?:^|\s)@(\p{L}*)$/u.exec(text)?.[1]
  const offer = typed === undefined ? [] : people.filter((p) => p.id !== user.id && p.name.toLowerCase().startsWith(typed.toLowerCase()))
  const send = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    try {
      await say(text.trim())
      setText('')
      await room.refetch()
    } catch (e) {
      toast.error('Не вдалося надіслати', { description: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <header className="flex h-16 flex-none items-center gap-3 border-b px-5">{children}</header>
      {room.isError ? (
        <Empty>Не вдалося відкрити розмову</Empty>
      ) : !room.data ? (
        <Skeleton className="m-4 flex-1" />
      ) : (
        <Feed items={room.data.messages}>
          {(m) =>
            m.kind === 'system' ? (
              <SystemLine text={m.text} at={m.at} />
            ) : (
              <div className={cn('flex max-w-[75%] items-end gap-2', m.author === me && 'self-end')}>
                {m.author !== me && <Avatar name={m.author} />}
                <div className={cn('flex min-w-0 flex-col gap-1', m.author === me && 'items-end')}>
                  <span className="num text-xs text-muted-foreground">{[...(m.author === me ? [] : [m.author, m.role]), hm(m.at)].filter(Boolean).join(' · ')}</span>
                  <span className={bubble(m.author === me)}>
                    {m.text.split(/(@\p{L}+)/u).map((p, i) =>
                      p.startsWith('@') && m.author !== me ? (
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
            )
          }
        </Feed>
      )}
      <div className="flex flex-none flex-col gap-3 border-t px-5 py-4">
        {offer.length > 0 && (
          <div role="group" aria-label="Згадати колегу" className="flex flex-wrap gap-1.5">
            {offer.map((p) => (
              <Button key={p.id} variant="outline" size="sm" onClick={() => setText(text.replace(/@\p{L}*$/u, `@${p.name.split(' ')[0]} `))}>
                {p.name}
              </Button>
            ))}
          </div>
        )}
        <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onEnter(() => void send())} rows={2} placeholder="Повідомлення… @ — згадати колегу" aria-label="Повідомлення" className={textareaClass} />
        <Button className="self-start" onClick={() => void send()} disabled={!text.trim() || busy}>
          {busy ? <LoaderCircle className="animate-spin" /> : <SendHorizontal />}
          Надіслати
        </Button>
      </div>
    </div>
  )
}
