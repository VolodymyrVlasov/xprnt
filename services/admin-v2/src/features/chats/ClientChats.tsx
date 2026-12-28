import { PanelRight, Check, ClipboardList, Clock, ExternalLink, FileText, Link2, LoaderCircle, Merge, Plus, SendHorizontal, Sparkles, Unlink } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Segmented } from '@/components/shared/Segmented'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { MergeContactsDialog } from '@/features/clients/MergeContactsDialog'
import { formatDayMonth, formatMoney } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

import { AiOrderDialog, DraftBox, FlagBadge, FormStopDialog, FormTile, RequisitesDialog, SummaryPanel } from './AiParts'
import type { FormDiff } from './aiTypes'
import { type ClientFilter, useAutoReply, useChat, useClientChats, useLinkChat, usePatchChat, useReadChat, useSend, useSendForm, useUnlinkChannel } from './api'
import { LinkDialog, NewContactDialog } from './dialogs'
import { BackButton, chatFrame, sideFrame, AttachButton, ChannelMark, Empty, Feed, FileTile, LinkedText, PersonAvatar, PickedFile, SearchField, SystemLine, Unread } from './parts'
import { SentPanel } from './SentPanel'
import { attachments, canWrite, feedChannel, type FeedView, fillTemplate } from './rules'
import type { Channel, ChatContext, ChatFile, ChatView } from './types'
import { blanks, bubble, CHANNEL_LABEL, CHANNELS, hm, onEnter, reach, replyNote, rowClass, shortTime, textareaClass } from './view'

const failed = (e: unknown) => toast.error((e as Error).message)
const NONE = 'none'

export function ClientChats({ ctx, active, onOpen }: { ctx: ChatContext; active: string | null; onOpen: (id: string | null) => void }) {
  const [tab, setTab] = useState<ClientFilter>('all')
  const [channel, setChannel] = useState<Channel | null>(null)
  const [q, setQ] = useState('')
  const list = useClientChats({ tab, channel, q: q.trim() })
  const phone = usePhone()
  const id = active ?? (phone ? null : list.data?.items[0]?.id) ?? null
  const chat = useChat(id)
  const read = useReadChat().mutate
  const unread = chat.data?.unread ?? 0
  useEffect(() => {
    if (id && unread > 0) read(id)
  }, [id, unread, read])

  return (
    <section className={cn('grid min-h-0 flex-1 grid-cols-[340px_minmax(0,1fr)_300px] overflow-hidden rounded-lg border bg-card', chatFrame(Boolean(active)))}>
      <div className="flex min-h-0 flex-col border-r phone:border-r-0">
        <div className="flex flex-none flex-col gap-2.5 border-b p-3">
          <div className="flex gap-2">
            <SearchField value={q} onChange={setQ} />
            <Select value={channel ?? NONE} onValueChange={(v) => setChannel(v === NONE ? null : (v as Channel))}>
              <SelectTrigger aria-label="Канал" className="w-[132px] flex-none">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Усі канали</SelectItem>
                {CHANNELS.map((c) => (
                  <SelectItem key={c} value={c}>
                    {CHANNEL_LABEL[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Segmented<ClientFilter>
            ariaLabel="Розмови"
            value={tab}
            onChange={setTab}
            className="w-full [&>button]:flex-1 [&>button]:justify-center"
            options={[
              { value: 'all', label: 'Усі' },
              { value: 'waiting', label: `Без відповіді ${list.data?.waiting || ''}` },
              { value: 'mine', label: 'Мої' },
            ]}
          />
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-auto">
          {!list.data && !list.isError && <Skeleton className="m-3 h-40" />}
          {list.isError && <Empty>Не вдалося завантажити розмови</Empty>}
          {list.data?.items.map((r) => (
            <button key={r.id} type="button" aria-current={r.id === id || undefined} onClick={() => onOpen(r.id)} className={rowClass(r.id === id)}>
              <PersonAvatar name={r.contactId ? r.name : null} channel={r.channel} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-baseline gap-2">
                  <b className="truncate text-[13px] font-semibold">{r.name}</b>
                  {r.flag && <span className="ml-auto flex-none self-center"><FlagBadge flag={r.flag} /></span>}
                  <span title={r.late ? 'Чекає довше за норму' : undefined} className={cn('num flex-none text-xs text-muted-foreground', !r.flag && 'ml-auto', r.late && 'font-semibold text-destructive')}>
                    {shortTime(r.lastAt)}
                  </span>
                </span>
                <span className="truncate text-xs text-muted-foreground">{r.contactId ? [r.company, r.orderNumber].filter(Boolean).join(' · ') || formatPhone(r.address) : formatPhone(r.address)}</span>
                <span className="flex items-center gap-2">
                  <span className={cn('truncate text-[13px]', r.unread ? 'font-medium' : 'text-muted-foreground')}>
                    {r.lastMine && 'Ви: '}
                    {r.lastText}
                  </span>
                  <Unread n={r.unread} />
                </span>
              </span>
            </button>
          ))}
          {list.data?.items.length === 0 && <Empty>Розмов немає</Empty>}
        </div>
      </div>
      {!id ? (
        <div className="col-span-2 flex">{list.data && <Empty>Розмов немає</Empty>}</div>
      ) : chat.isError ? (
        <div className="col-span-2 flex phone:col-span-1">
          <BackButton onClick={() => onOpen(null)} />
          <Empty>Не вдалося відкрити розмову</Empty>
        </div>
      ) : !chat.data ? (
        <Skeleton className="col-span-2 m-4 phone:col-span-1" />
      ) : (
        <>
          <Conversation key={chat.data.id} chat={chat.data} ctx={ctx} onOpen={onOpen} />
        </>
      )}
    </section>
  )
}

/** The feed and, beside it, the client or everything sent in the conversation. */
function Conversation({ chat, ctx, onOpen }: { chat: ChatView; ctx: ChatContext; onOpen: (id: string | null) => void }) {
  const [view, setView] = useState<FeedView | null>(null)
  /** a phone shows the panel over the conversation */
  const [panel, setPanel] = useState(false)
  const [side, setSide] = useState<'client' | 'summary' | 'sent'>('client')
  const [text, setText] = useState('')
  const [ordering, setOrdering] = useState(false)
  const [jump, setJump] = useState<string | null>(null)
  const only = feedChannel(chat.messages, view)
  useEffect(() => {
    if (!jump) return
    const t = setTimeout(() => setJump(null), 2500)
    return () => clearTimeout(t)
  }, [jump])
  const sent = attachments(chat.messages)
  const jumpTo = (id: string) => {
    setPanel(false)
    const m = chat.messages.find((x) => x.id === id)
    // the message may be hidden by the chosen channel
    if (only && m && only !== m.channel) setView(null)
    setJump(id)
  }
  const count = sent.media.length + sent.files.length + sent.links.length
  return (
    <>
      <Thread chat={chat} ctx={ctx} only={only} onView={setView} jump={jump} onJump={jumpTo} text={text} onText={setText} onBack={() => onOpen(null)} onPanel={() => setPanel(true)} />
      <aside className={cn('flex min-h-0 flex-col border-l', sideFrame(panel))}>
        <div className="flex h-16 flex-none items-center gap-1 border-b px-4 phone:px-2">
          <BackButton label="До розмови" onClick={() => setPanel(false)} />
          <Segmented<'client' | 'summary' | 'sent'>
            ariaLabel="Права панель"
            value={side}
            onChange={setSide}
            className="w-full [&>button]:flex-1 [&>button]:justify-center"
            options={[
              { value: 'client', label: 'Клієнт' },
              { value: 'summary', label: 'Підсумок' },
              { value: 'sent', label: <>Файли {count > 0 && <span className="num">{count}</span>}</> },
            ]}
          />
        </div>
        {side === 'client' ? (
          <ClientCard chat={chat} ctx={ctx} onOpen={onOpen} />
        ) : side === 'summary' ? (
          <SummaryPanel chat={chat} onJump={jumpTo} onOrder={() => setOrdering(true)} />
        ) : (
          <SentPanel sent={sent} onJump={(m) => jumpTo(m.id)} />
        )}
      </aside>
      {ordering && (
        <AiOrderDialog
          chat={chat}
          onClose={() => setOrdering(false)}
          onAsk={(q) => {
            setOrdering(false)
            setText(q)
          }}
          onJump={(id) => {
            setOrdering(false)
            jumpTo(id)
          }}
        />
      )}
    </>
  )
}

interface TextState {
  text: string
  onText: (text: string) => void
  onJump: (messageId: string) => void
}
function Thread({ chat, ctx, only, onView, jump, onBack, onPanel, ...text }: { onBack: () => void; onPanel: () => void; chat: ChatView; ctx: ChatContext; only: Channel | null; onView: (v: FeedView | null) => void; jump: string | null } & TextState) {
  const patch = usePatchChat(chat.id)
  const [picked, setPicked] = useState<string | null>(null)
  const [reading, setReading] = useState<string | null>(null)
  const used = CHANNELS.filter((c) => chat.messages.some((m) => m.channel === c && m.direction !== 'system'))
  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <header className="flex h-16 flex-none items-center gap-3 border-b px-5 phone:h-14 phone:gap-1.5 phone:px-2">
        <BackButton onClick={onBack} />
        <div className="flex min-w-0 flex-1 flex-col">
          <b className="truncate text-sm font-semibold">{chat.name}</b>
          <span className="truncate text-xs text-muted-foreground">{chat.contactId ? (chat.company ?? 'приватна особа') : formatPhone(chat.address)}</span>
        </div>
        {chat.canReply && chat.waiting && (
          <Button variant="ghost" size="icon" aria-label="Відповідь не потрібна" title="Відповідь не потрібна" disabled={patch.isPending} onClick={() => patch.mutate({ settled: true }, { onError: failed })}>
            <Check />
          </Button>
        )}
        {chat.orders.length > 0 && (
          <Select value={chat.orderNumber ?? NONE} disabled={!chat.canReply} onValueChange={(v) => patch.mutate({ orderNumber: v === NONE ? null : v }, { onError: failed })}>
            <SelectTrigger aria-label="Замовлення розмови" className="w-[190px] flex-none phone:w-[112px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {chat.orders.map((o) => (
                <SelectItem key={o.number} value={o.number}>
                  <span className="mono">{o.number}</span>
                </SelectItem>
              ))}
              <SelectItem value={NONE}>Без замовлення</SelectItem>
            </SelectContent>
          </Select>
        )}
        <Button variant="ghost" size="icon" aria-label="Клієнт, підсумок, файли" className="hidden flex-none phone:inline-flex" onClick={onPanel}>
          <PanelRight />
        </Button>
      </header>
      {used.length > 1 && (
        <div className="flex flex-none overflow-x-auto border-b px-5 py-2 phone:px-3">
          <Segmented<Channel | typeof NONE>
            ariaLabel="Канали стрічки"
            value={only ?? NONE}
            onChange={(v) => {
              onView(v === NONE ? null : { channel: v, seen: chat.messages.length })
              setPicked(null)
            }}
            options={[
              { value: NONE, label: 'Усі канали' },
              ...used.map((c) => ({
                value: c,
                ariaLabel: CHANNEL_LABEL[c],
                label: (
                  <>
                    <ChannelMark channel={c} size={16} />
                    {used.length <= 3 && CHANNEL_LABEL[c]}
                  </>
                ),
              })),
            ]}
          />
        </div>
      )}
      <Feed key={only ?? NONE} jump={jump} items={only ? chat.messages.filter((m) => m.channel === only || m.direction === 'system') : chat.messages}>
        {(m) => {
          if (m.direction === 'system') return <SystemLine text={m.text} at={m.at} />
          const mine = m.direction === 'out'
          return (
            <div className={cn('flex max-w-[78%] phone:max-w-[88%] flex-col gap-1', mine ? 'items-end self-end' : 'items-start')}>
              {m.text && <span className={bubble(mine)}><LinkedText text={m.text} /></span>}
              {m.file && <FileTile file={m.file} />}
              {chat.ai.requisites[m.id] && (
                <Button variant="outline" size="sm" onClick={() => setReading(m.id)}>
                  <Sparkles />
                  Заповнити картку з файлу
                </Button>
              )}
              {m.form && <FormTile form={m.form} />}
              <span className="num flex items-center gap-1.5 text-xs text-muted-foreground">
                <ChannelMark channel={m.channel} size={16} />
                {[mine && (m.ai ? 'ШІ' : m.auto ? 'Автовідповідь' : m.author), hm(m.at), m.read && 'прочитано'].filter(Boolean).join(' · ')}
              </span>
            </div>
          )
        }}
      </Feed>
      {chat.canReply && <Composer chat={chat} ctx={ctx} channel={only ?? chat.channel} picked={picked} onPick={setPicked} {...text} />}
      {reading && chat.ai.requisites[reading] && <RequisitesDialog file={chat.messages.find((m) => m.id === reading)?.file?.name ?? 'файлу'} data={chat.ai.requisites[reading]} onClose={() => setReading(null)} />}
    </div>
  )
}

/** `channel`: where the client wrote last or the channel shown in the feed; the answer goes there until the manager picks another. */
function Composer({ chat, ctx, channel, picked, onPick, text, onText, onJump }: { chat: ChatView; ctx: ChatContext; channel: Channel; picked: string | null; onPick: (key: string) => void } & TextState) {
  const key = (i: { channel: Channel; address: string }) => `${i.channel} ${i.address}`
  const to = chat.identities.find((i) => key(i) === picked) ?? chat.identities.find((i) => i.channel === channel) ?? chat.identities[0]
  const [file, setFile] = useState<ChatFile | null>(null)
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [ready, setReady] = useState('')
  const send = useSend(chat.id)
  const auto = useAutoReply(chat.id)
  const form = useSendForm(chat.id)
  const [diffs, setDiffs] = useState<FormDiff[] | null>(null)
  /** the proposal the manager has used or removed */
  const [hidden, setHidden] = useState<string | null>(null)
  const { draft } = chat.ai
  const setText = (v: string) => {
    onText(v)
    // the manager answers: the AI must not do it too
    if (v && draft?.sendAt && !auto.isPending) auto.mutate('hold', { onError: failed })
  }
  if (!to) return null
  const r = to.reply
  const note = replyNote(to.channel, r)
  const order = chat.orders.find((o) => o.number === chat.orderNumber)
  const fill = (t: { text: string }) => fillTemplate(t, { client: chat.contactId ? chat.name.split(' ')[0] : undefined, order: order?.number, sum: order?.total ? formatMoney(order.total) : undefined, ready: ready.trim() })
  const approved = ctx.templates.filter((t) => t.whatsapp === 'approved')
  const template = r.mode === 'template' ? (approved.find((t) => t.id === templateId) ?? approved[0]) : undefined
  const filled = template && fill(template)
  const can = template ? filled!.missing.length === 0 : canWrite(r) && (Boolean(text.trim()) || file !== null)
  const submit = () => {
    if (!can || send.isPending) return
    send.mutate(template ? { channel: to.channel, templateId: template.id, ready } : { channel: to.channel, text, ...(file ? { file } : {}) }, {
      onSuccess: () => {
        setText('')
        setFile(null)
        setReady('')
      },
      onError: failed,
    })
  }
  const sendForm = (force = false) =>
    form.mutate(
      { channel: to.channel, force },
      {
        onSuccess: (r) => {
          setDiffs(r.sent ? null : r.diffs)
          if (r.sent) toast.success('Форму замовлення надіслано')
        },
        onError: failed,
      },
    )
  return (
    <div className="flex flex-none flex-col gap-3 border-t px-5 py-4 phone:gap-2 phone:px-3 phone:py-2.5">
      <div className="flex items-center gap-3">
        <Select value={key(to)} onValueChange={onPick}>
          <SelectTrigger aria-label="Канал відповіді" className="w-[170px] flex-none">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {chat.identities.map((i) => (
              <SelectItem key={key(i)} value={key(i)}>
                <ChannelMark channel={i.channel} />
                {CHANNEL_LABEL[i.channel]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {note && (
          <span className={cn('flex items-center gap-1.5 text-xs text-muted-foreground', note.warn && 'text-warning')}>
            <Clock className="size-4 flex-none" />
            {note.text}
          </span>
        )}
      </div>
      {template && (
        <>
          <div className="flex gap-3">
            <Field label="Шаблон" className="flex-1">
              <Select value={template.id} onValueChange={setTemplateId}>
                <SelectTrigger aria-label="Шаблон" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {approved.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {template.text.includes('{ready}') && (
              <Field label="Коли забрати" className="flex-1">
                <Input aria-label="Коли забрати" value={ready} onChange={(e) => setReady(e.target.value)} placeholder="сьогодні до 19:00" />
              </Field>
            )}
          </div>
          <span className="rounded-md bg-muted px-3 py-2.5 text-[13px] leading-5">{blanks(filled!.text)}</span>
          {filled!.missing.includes('order') && <span className="text-xs text-warning">Виберіть замовлення розмови</span>}
        </>
      )}
      {canWrite(r) && (
        <>
          {draft && !text && hidden !== draft.variants[0] && (
            <DraftBox
              key={draft.variants[0]}
              draft={draft}
              busy={auto.isPending}
              onInsert={(v) => {
                setHidden(draft.variants[0])
                setText(v)
              }}
              onSendNow={() => auto.mutate('send', { onError: failed })}
              onHold={() => {
                setHidden(draft.variants[0])
                auto.mutate('hold', { onError: failed })
              }}
              onHide={() => setHidden(draft.variants[0])}
            />
          )}
          <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onEnter(submit)} placeholder="Повідомлення" aria-label="Повідомлення" rows={2} className={cn(textareaClass, 'field-sizing-content max-h-40')} />
          {file && <PickedFile file={file} onRemove={() => setFile(null)} />}
        </>
      )}
      {(template || canWrite(r)) && (
        <div className="flex items-center gap-1">
          <Button disabled={!can || send.isPending} onClick={submit}>
            {send.isPending ? <LoaderCircle className="animate-spin" /> : <SendHorizontal />}
            {template ? 'Надіслати шаблон' : 'Надіслати'}
          </Button>
          {template ? (
            <span className="ml-2 text-xs text-muted-foreground">≈ 0,03 $</span>
          ) : (
            <>
              <AttachButton className="ml-1" onPick={setFile} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Готова відповідь" title="Готова відповідь">
                    <FileText />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {ctx.templates.map((t) => (
                    <DropdownMenuItem key={t.id} onSelect={() => setText(blanks(fill(t).text))}>
                      {t.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              {chat.orderNumber && (
                <Button variant="ghost" size="icon" aria-label="Надіслати форму замовлення" title="Надіслати форму замовлення" disabled={form.isPending} onClick={() => sendForm()}>
                  {form.isPending ? <LoaderCircle className="animate-spin" /> : <ClipboardList />}
                </Button>
              )}
            </>
          )}
        </div>
      )}
      {diffs && (
        <FormStopDialog
          chat={chat}
          diffs={diffs}
          busy={form.isPending}
          onClose={() => setDiffs(null)}
          onForce={() => sendForm(true)}
          onJump={(id) => {
            setDiffs(null)
            onJump(id)
          }}
        />
      )}
    </div>
  )
}

function ClientCard({ chat, ctx, onOpen }: { chat: ChatView; ctx: ChatContext; onOpen: (id: string | null) => void }) {
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<'link' | 'new' | 'merge' | null>(null)
  const patch = usePatchChat(chat.id)
  const link = useLinkChat(chat.id)
  const unlink = useUnlinkChannel(chat.id)
  const linked = (v: ChatView) => {
    setDialog(null)
    toast.success(`Привʼязано до клієнта ${v.name}`)
    onOpen(v.id)
  }
  const head = 'm-0 text-[13px] font-semibold'
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="flex flex-col gap-3 border-b p-4">
        <div className="flex items-center gap-3">
          <PersonAvatar name={chat.contactId ? chat.name : null} />
          <span className="flex min-w-0 flex-1 flex-col">
            <b className="truncate text-sm font-semibold">{chat.name}</b>
            <span className="truncate text-xs text-muted-foreground">{chat.contactId ? (chat.company ?? 'приватна особа') : formatPhone(chat.address)}</span>
          </span>
          {chat.contactId && (
            <Button variant="ghost" size="icon" aria-label="Відкрити картку клієнта" title="Відкрити картку клієнта" onClick={() => void navigate(`/clients/contacts/${chat.contactId}`)}>
              <ExternalLink />
            </Button>
          )}
        </div>
        <Field label="Відповідальний">
          <Select value={chat.assigneeId ?? undefined} disabled={!chat.canReply} onValueChange={(v) => patch.mutate({ assigneeId: v }, { onError: failed })}>
            <SelectTrigger aria-label="Відповідальний" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ctx.people.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <div className="flex flex-col gap-2.5 border-b p-4">
        <h2 className={head}>Канали</h2>
        {chat.identities.map((i) => {
          const s = reach(i.channel, i.reply)
          return (
            <div key={`${i.channel}${i.address}`} className="flex items-center gap-2.5">
              <ChannelMark channel={i.channel} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="num truncate text-[13px]">{formatPhone(i.address)}</span>
                <span className={cn('num text-xs text-muted-foreground', s.warn && 'text-warning')}>{s.text}</span>
              </span>
              {chat.contactId && chat.canReply && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Відвʼязати ${CHANNEL_LABEL[i.channel]}`}
                  title="Відвʼязати канал"
                  disabled={unlink.isPending}
                  onClick={() =>
                    unlink.mutate(i, {
                      onSuccess: () => toast.success(`${CHANNEL_LABEL[i.channel]} відвʼязано`, { description: 'Листування каналу стало окремою розмовою' }),
                      onError: failed,
                    })
                  }
                >
                  <Unlink />
                </Button>
              )}
            </div>
          )
        })}
      </div>
      {chat.contactId ? (
        <div className="flex flex-col gap-2.5 p-4">
          {chat.duplicate && chat.canReply && (
            <div className="flex items-center gap-2 rounded-md bg-warning-soft px-3 py-2 text-[13px]">
              <span className="min-w-0 flex-1">Можливий дубль: {chat.duplicate.name}</span>
              <Button variant="outline" size="sm" onClick={() => setDialog('merge')}>
                <Merge />
                Обʼєднати
              </Button>
            </div>
          )}
          <h2 className={head}>Відкриті замовлення</h2>
          {chat.orders.map((o) => (
            <button key={o.number} type="button" onClick={() => void navigate(`/orders/${o.number}`)} className="flex cursor-pointer flex-col gap-1 rounded-md border bg-transparent px-3 py-2.5 text-left hover:bg-accent/60">
              <span className="flex items-center justify-between gap-2">
                <span className="mono text-[13px]">{o.number}</span>
                <StatusBadge status={o.status} />
              </span>
              <span className="text-[13px]">{o.summary}</span>
              <span className="num text-xs text-muted-foreground">{[o.total && `${formatMoney(o.total)}`, o.finishAt && `до ${formatDayMonth(o.finishAt)}`].filter(Boolean).join(' · ')}</span>
            </button>
          ))}
          {chat.orders.length === 0 && <span className="text-[13px] text-muted-foreground">Немає</span>}
          {chat.canReply && (
            <Button variant="outline" onClick={() => void navigate('/orders/new', { state: { pick: { contactId: chat.contactId } } })}>
              <Plus />
              Нове замовлення
            </Button>
          )}
        </div>
      ) : (
        chat.canReply && (
          <div className="flex flex-col gap-2.5 p-4">
            {chat.matches.length > 0 && <h2 className={head}>Можливо, це</h2>}
            {chat.matches.map((m) => (
              <div key={m.id} className="flex items-center gap-2.5">
                <PersonAvatar name={m.name} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13px]">{m.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{m.company}</span>
                  <span className="truncate text-xs text-muted-foreground">{m.reason}</span>
                </span>
                <Button variant="outline" size="sm" disabled={link.isPending} onClick={() => link.mutate({ contactId: m.id }, { onSuccess: linked, onError: failed })}>
                  Привʼязати
                </Button>
              </div>
            ))}
            <Button variant="outline" onClick={() => setDialog('link')}>
              <Link2 />
              Вибрати клієнта
            </Button>
            <Button variant="outline" onClick={() => setDialog('new')}>
              <Plus />
              Новий контакт
            </Button>
          </div>
        )
      )}
      {dialog === 'link' && <LinkDialog chat={chat} onClose={() => setDialog(null)} onDone={linked} />}
      {dialog === 'new' && <NewContactDialog chat={chat} onClose={() => setDialog(null)} onDone={linked} />}
      {dialog === 'merge' && chat.contactId && chat.duplicate && <MergeContactsDialog ids={[chat.contactId, chat.duplicate.id]} onOpenChange={() => setDialog(null)} onMerged={() => (setDialog(null), onOpen(null))} />}
    </div>
  )
}
