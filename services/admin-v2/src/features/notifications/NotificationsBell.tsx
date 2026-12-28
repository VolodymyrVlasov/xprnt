import { Bell, Settings } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useCurrentUser } from '@/features/auth/authStore'
import { cn } from '@/lib/utils'
import type { AppNotification } from '@/types/notifications'

import { useMarkRead, useNotifications } from './api'
import { NOTIF_ICON, notifLink, TOAST_TYPE, when } from './meta'

/**
 * Bell in the app header (Notif-Popover): events only, messages of people are in «Чати». Red unread counter;
 * popover 400 px with the last 6, «Усі / Згадки», «Позначити всі прочитаними». New ones also pop up as toasts
 * (8 s, click opens what the event is about).
 */
export function NotificationsBell() {
  const navigate = useNavigate()
  const isAdmin = useCurrentUser().role.role === 'admin'
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'all' | 'mentions'>('all')
  const q = useNotifications(tab)
  const all = useNotifications('all')
  const markRead = useMarkRead()
  const unread = all.data?.unread ?? 0

  const openItem = async (n: AppNotification) => {
    setOpen(false)
    await markRead({ ids: [n.id] })
    const to = notifLink(n)
    if (to) void navigate(to)
  }
  const openRef = useRef(openItem)
  useEffect(() => {
    openRef.current = openItem
  })

  // toasts for notifications that arrive while the app is open
  const known = useRef<Set<string> | null>(null)
  useEffect(() => {
    const items = all.data?.items
    if (!items) return
    if (known.current)
      for (const n of items.filter((x) => !x.read && !known.current!.has(x.id)).slice(0, 3))
        toast[TOAST_TYPE[n.type]](n.title, { id: `notif-${n.id}`, description: n.order ?? n.text, duration: 8000, action: { label: 'Відкрити', onClick: () => void openRef.current(n) } })
    known.current = new Set(items.map((x) => x.id))
  }, [all.data])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unread ? `Сповіщення: ${unread} нових` : 'Сповіщення'} title="Сповіщення">
          <Bell />
          {unread > 0 && (
            <span className="num absolute top-[3px] right-0.5 h-4 min-w-4 rounded-lg bg-destructive px-1 text-center text-[10px] leading-4 font-semibold text-destructive-foreground shadow-[0_0_0_2px_var(--background)]">{unread}</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-[400px] flex-col gap-0 p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <span className="font-semibold">Сповіщення</span>
          <button type="button" disabled={!unread} onClick={() => void markRead({ all: true })} className="cursor-pointer border-none bg-transparent p-0 text-[13px] text-primary hover:underline disabled:cursor-default disabled:text-muted-foreground disabled:no-underline">
            Позначити всі прочитаними
          </button>
        </div>
        <div className="px-3 pt-3">
          <Segmented
            ariaLabel="Сповіщення"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'all', label: `Усі ${all.data?.total ?? ''}` },
              { value: 'mentions', label: `Згадки ${all.data?.mentions ?? ''}` },
            ]}
          />
        </div>
        <div className="flex flex-col p-2">
          {(q.data?.items ?? []).map((n) => {
            const I = NOTIF_ICON[n.type]
            return (
              <button key={n.id} type="button" onClick={() => void openItem(n)} className={cn('flex cursor-pointer items-start gap-3 rounded-md border-none px-3 py-2.5 text-left hover:bg-accent', !n.read ? 'bg-primary/5' : 'bg-transparent')}>
                <I.icon className={cn('mt-0.5 size-4 flex-none', I.cls)} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[13px] leading-[18px]">
                    <b className="font-semibold">{n.title.split(' — ')[0]}</b>
                    {n.title.includes(' — ') ? ` — ${n.title.split(' — ').slice(1).join(' — ')}` : ''}
                  </span>
                  <span className="num text-xs text-muted-foreground">
                    {n.order ? `${n.order} · ` : ''}
                    {when(n.at)}
                  </span>
                </span>
                {!n.read && <span className="mt-1.5 size-2 flex-none rounded-full bg-primary" />}
              </button>
            )
          })}
          {q.data && q.data.items.length === 0 && <span className="px-3 py-6 text-center text-[13px] text-muted-foreground">Сповіщень немає</span>}
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              void navigate('/system/settings/chats')
            }}
            className="flex h-11 cursor-pointer items-center justify-center gap-1.5 border-x-0 border-t border-b-0 bg-transparent text-[13px] text-primary hover:bg-accent"
          >
            <Settings className="size-4" />
            Налаштувати сповіщення
          </button>
        )}
      </PopoverContent>
    </Popover>
  )
}
