import { Link2, LoaderCircle, Plus, SendHorizontal } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ROLE_LABEL } from '@/lib/permissions'
import { formatPhone } from '@/lib/phone'
import { cn } from '@/lib/utils'
import { useCurrentUser } from '@/features/auth/authStore'

import { useContactSearch, useLinkChat, useNewRoom, useReach, useStartChat } from './api'
import { ChannelMark, PersonAvatar, SearchField } from './parts'
import { canWrite, fillTemplate, offeredChannel } from './rules'
import type { Channel, ChatContext, ChatPerson, ChatView, ContactOption } from './types'
import { CHANNEL_LABEL, reach, shortTime, textareaClass } from './view'

const failed = (e: unknown) => toast.error((e as Error).message)

/** Frame of the dialogs of this section: the main button first. */
export function Sheet({ title, onClose, onSubmit, action, disabled, busy, children }: { title: string; onClose: () => void; onSubmit: () => void; action: React.ReactNode; disabled?: boolean; busy?: boolean; children: React.ReactNode }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-auto sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">{title}</DialogDescription>
        </DialogHeader>
        <form
          className="flex min-w-0 flex-col gap-4"
          style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}
          onSubmit={(e) => {
            e.preventDefault()
            if (!disabled && !busy) onSubmit()
          }}
        >
          {children}
          <div className="flex gap-2">
            <Button type="submit" disabled={disabled || busy}>
              {busy && <LoaderCircle className="animate-spin" />}
              {action}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              Скасувати
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const optionClass = (on: boolean) => cn('flex min-h-[52px] cursor-pointer items-center gap-3 border-b px-3 py-2 last:border-b-0 has-disabled:cursor-default has-disabled:opacity-50', on && 'bg-accent')

function ContactList({ q, value, onChange, reasons }: { q: string; value: string | null; onChange: (c: ContactOption) => void; reasons?: Map<string, string> }) {
  const found = useContactSearch(q.trim())
  // who fits is offered first, before anything is typed
  const items = q.trim() ? found.data : found.data && [...found.data].sort((a, b) => Number(reasons?.has(b.id) ?? 0) - Number(reasons?.has(a.id) ?? 0))
  return (
    <div role="radiogroup" aria-label="Клієнти" className="max-h-[270px] overflow-auto rounded-md border">
      {items?.map((c) => (
        <label key={c.id} className={optionClass(c.id === value)}>
          <input type="radio" name="contact" checked={c.id === value} onChange={() => onChange(c)} className="accent-[var(--primary)]" />
          <PersonAvatar name={c.name} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[13px] font-medium">{c.name}</span>
            <span className="num truncate text-xs text-muted-foreground">{[c.company ?? 'приватна особа', c.phone && formatPhone(c.phone)].filter(Boolean).join(' · ')}</span>
          </span>
          {reasons?.has(c.id) && <span className="text-xs text-muted-foreground">{reasons.get(c.id)}</span>}
        </label>
      ))}
      {items?.length === 0 && <p className="m-0 px-3 py-4 text-[13px] text-muted-foreground">Нікого не знайдено</p>}
    </div>
  )
}

/** «Привʼязати до клієнта» (Chat-Link). */
export function LinkDialog({ chat, onClose, onDone }: { chat: ChatView; onClose: () => void; onDone: (v: ChatView) => void }) {
  const [q, setQ] = useState('')
  const [id, setId] = useState<string | null>(chat.matches[0]?.id ?? null)
  const theirs = useReach(id).data?.filter((i) => i.address && i.reply.reason !== 'neverWrote' && i.reply.reason !== 'notSubscribed' && !chat.identities.some((x) => x.channel === i.channel && x.address === i.address))
  const link = useLinkChat(chat.id)
  return (
    <Sheet
      title="Привʼязати до клієнта"
      onClose={onClose}
      disabled={!id}
      busy={link.isPending}
      onSubmit={() => link.mutate({ contactId: id! }, { onSuccess: onDone, onError: failed })}
      action={
        <>
          <Link2 />
          Привʼязати
        </>
      }
    >
      <SearchField autoFocus value={q} onChange={setQ} label="Пошук клієнта" placeholder="Імʼя, телефон, компанія, замовлення" />
      <ContactList q={q} value={id} onChange={(c) => setId(c.id)} reasons={new Map(chat.matches.map((m) => [m.id, m.reason]))} />
      {theirs && theirs.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted px-3 py-2.5 text-[13px]">
          <b className="mr-auto font-semibold">Стане однією розмовою</b>
          {[...chat.identities, ...theirs].map((i) => (
            <span key={`${i.channel}${i.address}`} className="num flex items-center gap-1.5">
              <ChannelMark channel={i.channel} />
              {formatPhone(i.address)}
            </span>
          ))}
        </div>
      )}
    </Sheet>
  )
}

export function NewContactDialog({ chat, onClose, onDone }: { chat: ChatView; onClose: () => void; onDone: (v: ChatView) => void }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState(chat.address.startsWith('+') ? chat.address : '')
  const link = useLinkChat(chat.id)
  return (
    <Sheet
      title="Новий контакт"
      onClose={onClose}
      disabled={!name.trim()}
      busy={link.isPending}
      onSubmit={() => link.mutate({ contact: { name, phone } }, { onSuccess: onDone, onError: failed })}
      action={
        <>
          <Plus />
          Створити
        </>
      }
    >
      <Field label="Імʼя та прізвище">
        <Input autoFocus aria-label="Імʼя та прізвище" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Телефон">
        <Input type="tel" aria-label="Телефон" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </Field>
      <span className="num flex items-center gap-2 text-[13px]">
        <ChannelMark channel={chat.channel} />
        {formatPhone(chat.address)}
      </span>
    </Sheet>
  )
}

/** «Написати клієнту» (Chat-Start): only the channels that let us write are offered. */
export function StartDialog({ ctx, onClose, onDone }: { ctx: ChatContext; onClose: () => void; onDone: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [contact, setContact] = useState<ContactOption | null>(null)
  const [picked, setPicked] = useState<Channel | null>(null)
  const [text, setText] = useState('')
  const [templateId, setTemplateId] = useState<string | null>(null)
  const channels = useReach(contact?.id ?? null)
  const start = useStartChat()
  const usable = (channels.data ?? []).filter((i) => i.address && i.reply.mode !== 'closed')
  const to = usable.find((i) => i.channel === picked) ?? offeredChannel(usable)
  const last = channels.data?.reduce<string | null>((x, i) => (i.lastAt && i.lastAt > (x ?? '') ? i.lastAt : x), null)
  // a template about an order is sent from the conversation, where the order is chosen
  const templates = ctx.templates.filter((t) => t.whatsapp === 'approved')
  const byTemplate = to?.reply.mode === 'template'
  const filled = (t: { text: string }) => fillTemplate(t, { client: contact?.name.split(' ')[0] })
  const fits = templates.filter((t) => filled(t).missing.length === 0)
  const template = byTemplate ? (fits.find((t) => t.id === templateId) ?? fits[0]) : undefined
  const ready = to && contact && (byTemplate ? Boolean(template) : canWrite(to.reply) && Boolean(text.trim()))
  return (
    <Sheet
      title="Написати клієнту"
      onClose={onClose}
      disabled={!ready}
      busy={start.isPending}
      onSubmit={() =>
        start.mutate(
          { contactId: contact!.id, channel: to!.channel, address: to!.address, ...(template ? { templateId: template.id } : { text }) },
          {
            onSuccess: (v) => {
              onClose()
              onDone(v.id)
            },
            onError: failed,
          },
        )
      }
      action={
        <>
          <SendHorizontal />
          Надіслати
        </>
      }
    >
      {!contact ? (
        <>
          <SearchField autoFocus value={q} onChange={setQ} label="Пошук клієнта" placeholder="Імʼя, телефон, компанія, замовлення" />
          <ContactList q={q} value={null} onChange={setContact} />
        </>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <PersonAvatar name={contact.name} />
            <span className="min-w-0 flex-1 truncate text-sm">{[contact.name, contact.company].filter(Boolean).join(' · ')}</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => (setContact(null), setPicked(null))}>
              Змінити
            </Button>
          </div>
          <div role="radiogroup" aria-label="Канал" className="overflow-hidden rounded-md border">
            {channels.data?.map((i) => (
              <label key={i.channel} className={optionClass(i === to)}>
                <input type="radio" name="channel" checked={i === to} disabled={!usable.includes(i)} onChange={() => setPicked(i.channel)} className="accent-[var(--primary)]" />
                <ChannelMark channel={i.channel} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-baseline gap-2 text-[13px] font-medium">
                    {CHANNEL_LABEL[i.channel]}
                    {last && i.lastAt === last && <span className="num text-xs font-normal text-primary">останній звʼязок {shortTime(last)}</span>}
                  </span>
                  {i.address && <span className="num truncate text-xs text-muted-foreground">{formatPhone(i.address)}</span>}
                </span>
                <span className="num text-xs text-muted-foreground">{reach(i.channel, i.reply).text}</span>
              </label>
            ))}
          </div>
          {byTemplate ? (
            fits.length === 0 ? (
              <span className="text-[13px] text-warning">Немає погодженого шаблону без даних замовлення</span>
            ) : (
              <div role="radiogroup" aria-label="Шаблон" className="overflow-hidden rounded-md border">
                {fits.map((t) => (
                  <label key={t.id} className={optionClass(t === template)}>
                    <input type="radio" name="template" checked={t === template} onChange={() => setTemplateId(t.id)} className="accent-[var(--primary)]" />
                    <span className="text-[13px]">{filled(t).text}</span>
                  </label>
                ))}
              </div>
            )
          ) : (
            to && (
              <Field label="Повідомлення">
                <textarea aria-label="Повідомлення" rows={3} value={text} onChange={(e) => setText(e.target.value)} className={textareaClass} />
              </Field>
            )
          )}
        </>
      )}
    </Sheet>
  )
}

export function NewRoomDialog({ people, onClose, onDone }: { people: ChatPerson[]; onClose: () => void; onDone: (id: string) => void }) {
  const me = useCurrentUser().id
  const [ids, setIds] = useState<string[]>([])
  const [title, setTitle] = useState('')
  const create = useNewRoom()
  const group = ids.length > 1
  return (
    <Sheet
      title="Нова розмова"
      onClose={onClose}
      disabled={!ids.length || (group && !title.trim())}
      busy={create.isPending}
      onSubmit={() =>
        create.mutate(
          { memberIds: ids, title: group ? title : undefined },
          {
            onSuccess: (r) => {
              onClose()
              onDone(r.id)
            },
            onError: failed,
          },
        )
      }
      action="Почати розмову"
    >
      <div role="group" aria-label="Колеги" className="overflow-hidden rounded-md border">
        {people
          .filter((p) => p.id !== me)
          .map((p) => (
            <label key={p.id} className={optionClass(ids.includes(p.id))}>
              <Checkbox checked={ids.includes(p.id)} onCheckedChange={(v) => setIds(v ? [...ids, p.id] : ids.filter((x) => x !== p.id))} />
              <PersonAvatar name={p.name} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[13px] font-medium">{p.name}</span>
                <span className="text-xs text-muted-foreground">{ROLE_LABEL[p.role]}</span>
              </span>
            </label>
          ))}
      </div>
      {group && (
        <Field label="Назва групи">
          <Input aria-label="Назва групи" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
      )}
    </Sheet>
  )
}
