import { CircleAlert, Plus, RefreshCw, Settings } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'

import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { usePhone } from '@/lib/usePhone'

import { useChatContext, useUnread } from './api'
import { ClientChats } from './ClientChats'
import { NewRoomDialog, StartDialog } from './dialogs'
import { InternalChats } from './InternalChats'
import type { ChatTab } from './types'

/** «Чати» (Chat-Clients, Chat-Internal, Chat-Workshop): conversations with clients of every channel, colleagues in their own tab. */
export function ChatsPage() {
  const navigate = useNavigate()
  const phone = usePhone()
  const isAdmin = useCurrentUser().role.role === 'admin'
  const [params, setParams] = useSearchParams()
  const [adding, setAdding] = useState(false)
  const ctx = useChatContext()
  const unread = useUnread().data
  if (ctx.isError)
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Не вдалося завантажити чати">
          <Button onClick={() => void ctx.refetch()}>
            <RefreshCw />
            Спробувати ще раз
          </Button>
        </StateBlock>
      </section>
    )
  if (!ctx.data) return <Skeleton className="flex-1 rounded-lg" />

  const { access } = ctx.data
  const seesClients = access.clients !== 'none'
  const asked = params.get('tab')
  const tab: ChatTab = !seesClients ? 'internal' : params.has('chat') ? 'clients' : asked === 'clients' || asked === 'internal' ? asked : params.has('room') ? 'internal' : access.first
  // on a phone a conversation is a screen of its own, so the back gesture returns to the list
  const openChat = (id: string | null) => setParams(id ? { tab: 'clients', chat: id } : { tab: 'clients' }, { replace: !(phone && id && !params.has('chat')) })
  const openRoom = (id: string | null) => setParams(id ? { tab: 'internal', room: id } : { tab: 'internal' }, { replace: !(phone && id && !params.has('room')) })
  const label = (name: string, n?: number) => (
    <>
      {name}
      {n ? <span className="num text-muted-foreground">{n}</span> : null}
    </>
  )
  return (
    <>
      <div className="flex items-center gap-3 phone:flex-wrap phone:gap-2">
        {(tab === 'internal' || access.clients === 'reply') && (
          <Button onClick={() => setAdding(true)}>
            <Plus />
            {tab === 'clients' ? 'Написати клієнту' : 'Нова розмова'}
          </Button>
        )}
        {seesClients && (
          <Segmented<ChatTab>
            ariaLabel="Розділ"
            value={tab}
            onChange={(t) => setParams({ tab: t }, { replace: true })}
            className="[&>button]:h-8 phone:order-first phone:w-full phone:[&>button]:h-9 phone:[&>button]:flex-1 phone:[&>button]:justify-center"
            options={[
              { value: 'clients', label: label('Клієнти', unread?.clients) },
              { value: 'internal', label: label('Внутрішні', unread?.internal) },
            ]}
          />
        )}
        {isAdmin && (
          <Button variant="outline" size="icon" className="ml-auto" aria-label="Налаштування чатів" title="Налаштування чатів" onClick={() => void navigate('/system/settings/chats')}>
            <Settings />
          </Button>
        )}
      </div>
      {tab === 'clients' ? <ClientChats ctx={ctx.data} active={params.get('chat')} onOpen={openChat} /> : <InternalChats ctx={ctx.data} active={params.get('room')} onOpen={openRoom} />}
      {adding && tab === 'clients' && <StartDialog ctx={ctx.data} onClose={() => setAdding(false)} onDone={openChat} />}
      {adding && tab === 'internal' && <NewRoomDialog people={ctx.data.people} onClose={() => setAdding(false)} onDone={openRoom} />}
    </>
  )
}
