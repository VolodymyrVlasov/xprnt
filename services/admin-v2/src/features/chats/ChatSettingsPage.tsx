import { CircleAlert, LoaderCircle, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useCurrentUser } from '@/features/auth/authStore'
import { SettingsTabs } from '@/features/system/SettingsTabs'
import { formatDateTime } from '@/lib/format'
import { ROLE_LABEL, ROLES } from '@/lib/permissions'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { TOPIC_LABEL } from './ai'
import type { AiFeature, AiModel, AiSettings, AiTopic } from './aiTypes'
import { useAiLog, useChannelAct, useChatContext, useChatSettings, useSaveChatSettings } from './api'
import { Sheet } from './dialogs'
import { ChannelMark } from './parts'
import { CHANNEL_FACTS } from './rules'
import type { Channel, ChannelSettings, ChatEvent, ChatPerson, ChatSettings, ChatTab, ClientAccess, ReplyTemplate } from './types'
import { CHANNEL_LABEL, textareaClass } from './view'

type Tab = 'channels' | 'access' | 'events' | 'replies' | 'ai'
const TABS: { value: Tab; label: string }[] = [
  { value: 'channels', label: 'Канали' },
  { value: 'access', label: 'Доступ' },
  { value: 'events', label: 'Сповіщення' },
  { value: 'replies', label: 'Відповіді' },
  { value: 'ai', label: 'ШІ' },
]
const EVENTS: [ChatEvent, string][] = [
  ['client_message', 'Повідомлення клієнта'],
  ['waiting', 'Клієнт чекає відповіді довше за норму'],
  ['mention', 'Мене згадали'],
  ['colleague_message', 'Повідомлення колеги'],
  ['assigned', 'Мене призначено'],
  ['status', 'Змінився стан мого замовлення'],
  ['urgent', 'Терміново: до дедлайну 3 год'],
  ['payment_error', 'Помилка оплати'],
  ['breakdown', 'Поломка обладнання'],
  ['new_order', 'Нове замовлення з сайту'],
]
const failed = (e: unknown) => toast.error((e as Error).message)
const card = 'overflow-hidden rounded-lg border bg-card'
const th = 'h-10 border-b bg-muted px-4 text-left text-[13px] font-medium text-muted-foreground'

/** Система → Налаштування → «Чати» (Chat-Set-Channels, Chat-Set-Access, Chat-Set-Events, Chat-Set-Replies). */
export function ChatSettingsPage() {
  usePageTitle('Налаштування чатів')
  if (useCurrentUser().role.role !== 'admin') return <ForbiddenPage />
  return <Settings />
}

function Settings() {
  const [tab, setTab] = useState<Tab>('channels')
  const saved = useChatSettings()
  const people = useChatContext().data?.people ?? []
  const save = useSaveChatSettings()
  const [draft, setDraft] = useState<Partial<ChatSettings>>({})
  const s = saved.data && { ...saved.data, ...draft }
  const dirty = saved.data !== undefined && (Object.keys(draft) as (keyof ChatSettings)[]).some((k) => JSON.stringify(draft[k]) !== JSON.stringify(saved.data[k]))
  const change = (p: Partial<ChatSettings>) => setDraft((d) => ({ ...d, ...p }))
  return (
    <div className="flex flex-col gap-4 pb-6">
      {(tab !== 'channels' || dirty) && (
        <div className="flex gap-2">
          <Button
            disabled={!dirty || save.isPending}
            onClick={() =>
              save.mutate(draft, {
                onSuccess: () => {
                  setDraft({})
                  toast.success('Налаштування чатів збережено')
                },
                onError: failed,
              })
            }
          >
            {save.isPending && <LoaderCircle className="animate-spin" />}
            Зберегти
          </Button>
          <Button variant="outline" disabled={!dirty || save.isPending} onClick={() => setDraft({})}>
            Скасувати
          </Button>
        </div>
      )}
      <SettingsTabs value="chats" />
      <Segmented<Tab> ariaLabel="Чати" value={tab} onChange={setTab} options={TABS} className="w-full" />
      {saved.isError ? (
        <StateBlock tone="error" icon={<CircleAlert />} title="Не вдалося завантажити налаштування">
          <Button onClick={() => void saved.refetch()}>
            <RefreshCw />
            Спробувати ще раз
          </Button>
        </StateBlock>
      ) : !s ? (
        <Skeleton className="h-96" />
      ) : tab === 'channels' ? (
        <Channels items={s.channels} />
      ) : tab === 'access' ? (
        <Access s={s} people={people} change={change} />
      ) : tab === 'events' ? (
        <Events s={s} change={change} />
      ) : tab === 'replies' ? (
        <Replies s={s} change={change} />
      ) : (
        <Ai value={s.ai} onChange={(p) => change({ ai: { ...s.ai, ...p } })} />
      )}
    </div>
  )
}

const facts = (c: Channel): [string, string][] => {
  const f = CHANNEL_FACTS[c]
  return [
    ['Хто пише першим', f.first],
    ['Відповідь', f.reply],
    ...(c === 'email' ? [] : ([['Після 24 год', f.after]] as [string, string][])),
    ['Вартість', f.cost],
    ['Потрібно', f.needs],
  ]
}
const Facts = ({ rows }: { rows: [string, string][] }) => (
  <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]">
    {rows.map(([k, v]) => (
      <div key={k} className="contents">
        <dt className="text-muted-foreground">{k}</dt>
        <dd className="num m-0 text-right">{v}</dd>
      </div>
    ))}
  </dl>
)

function Channels({ items }: { items: ChannelSettings[] }) {
  const [open, setOpen] = useState<Channel>(items[0].channel)
  const [connecting, setConnecting] = useState<Channel | null>(null)
  const save = useSaveChatSettings()
  const act = useChannelAct()
  const c = items.find((x) => x.channel === open)!
  const label = CHANNEL_LABEL[c.channel]
  return (
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] phone:grid-cols-1 items-start gap-4">
      <section aria-label="Канали" className={card}>
        <h2 className="card-head m-0 text-sm font-semibold">Канали</h2>
        {items.map((x) => (
          <div key={x.channel} className={cn('flex min-h-16 items-center gap-3 border-t px-4 py-2 first-of-type:border-t-0', x === c && 'bg-accent/60')}>
            <ChannelMark channel={x.channel} size={28} />
            <button type="button" aria-pressed={x === c} onClick={() => setOpen(x.channel)} className="flex min-w-0 flex-1 cursor-pointer flex-col border-none bg-transparent p-0 text-left">
              <span className="font-medium">{CHANNEL_LABEL[x.channel]}</span>
              <span className="num truncate text-xs text-muted-foreground">{x.account}</span>
            </button>
            <Badge className={cn('rounded-sm', x.connected && x.enabled ? 'bg-success-soft text-success' : 'bg-muted text-muted-foreground')}>{!x.connected ? 'Не підключено' : x.enabled ? 'Працює' : 'Вимкнено'}</Badge>
            {x.connected ? (
              <Switch checked={x.enabled} aria-label={CHANNEL_LABEL[x.channel]} disabled={save.isPending} onCheckedChange={(enabled) => save.mutate({ channels: items.map((y) => (y === x ? { ...y, enabled } : y)) }, { onError: failed })} />
            ) : (
              <Button variant="outline" onClick={() => setConnecting(x.channel)}>
                Підключити
              </Button>
            )}
          </div>
        ))}
      </section>
      <section aria-label={label} className={card}>
        <div className="card-head">
          <h2 className="m-0 flex-1 text-sm font-semibold">{label}</h2>
          {c.connected && (
            <Button variant="ghost" size="icon-sm" aria-label="Відключити канал" title="Відключити канал" disabled={act.isPending} onClick={() => act.mutate({ channel: c.channel, act: 'disconnect' }, { onSuccess: () => toast.success(`${label} відключено`, { description: 'Листування лишилося в чатах' }), onError: failed })}>
              <Trash2 />
            </Button>
          )}
        </div>
        <div className="flex flex-col items-start gap-4 p-4 [&>dl]:w-full">
          <Facts rows={[['Обліковий запис', c.account || '—'], ...facts(c.channel), ['Остання перевірка', c.checkedAt ? formatDateTime(c.checkedAt) : '—']]} />
          {c.connected && (
            <Button variant="outline" disabled={act.isPending} onClick={() => act.mutate({ channel: c.channel, act: 'check' }, { onSuccess: () => toast.success(`${label} відповідає`), onError: failed })}>
              Перевірити звʼязок
            </Button>
          )}
        </div>
      </section>
      {connecting && <Connect c={items.find((x) => x.channel === connecting)!} onClose={() => setConnecting(null)} />}
    </div>
  )
}

const ACCOUNT: Record<Channel, string> = { telegram: 'Номер', whatsapp: 'Номер', viber: 'Назва бота', instagram: 'Обліковий запис', email: 'Адреса' }
/** «Підключити …» (Chat-Set-Connect): what the channel asks for is visible before connecting. */
function Connect({ c, onClose }: { c: ChannelSettings; onClose: () => void }) {
  const [account, setAccount] = useState(c.account)
  const [key, setKey] = useState('')
  const act = useChannelAct()
  const label = CHANNEL_LABEL[c.channel]
  return (
    <Sheet
      title={`Підключити ${c.channel === 'email' ? 'пошту' : label}`}
      onClose={onClose}
      disabled={!account.trim() || !key.trim()}
      busy={act.isPending}
      onSubmit={() =>
        act.mutate(
          { channel: c.channel, act: 'connect', body: { account, key } },
          {
            onSuccess: () => {
              onClose()
              toast.success(`${label} підключено`)
            },
            onError: failed,
          },
        )
      }
      action="Підключити"
    >
      <Facts rows={facts(c.channel)} />
      <Field label={ACCOUNT[c.channel]}>
        <Input aria-label={ACCOUNT[c.channel]} value={account} onChange={(e) => setAccount(e.target.value)} />
      </Field>
      <Field label="Ключ доступу">
        <Input type="password" autoComplete="off" aria-label="Ключ доступу" value={key} onChange={(e) => setKey(e.target.value)} />
      </Field>
    </Sheet>
  )
}

type Change = (p: Partial<ChatSettings>) => void
function Access({ s, people, change }: { s: ChatSettings; people: ChatPerson[]; change: Change }) {
  return (
    <>
      <section className={card}>
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr>
              {['Роль', 'Розмови з клієнтами', 'Які розмови', 'Перша вкладка'].map((h) => (
                <th key={h} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROLES.map((r) => {
              const a = s.access[r]
              const set = (p: Partial<typeof a>) => change({ access: { ...s.access, [r]: { ...a, ...p } } })
              return (
                <tr key={r} className="h-14 border-b last:border-b-0">
                  <td className="px-4 font-medium">{ROLE_LABEL[r]}</td>
                  <td className="px-4">
                    <Segmented<ClientAccess>
                      ariaLabel={`${ROLE_LABEL[r]}: розмови з клієнтами`}
                      value={a.clients}
                      onChange={(clients) => set(clients === 'none' ? { clients, first: 'internal' } : { clients })}
                      options={[
                        { value: 'none', label: 'Немає' },
                        { value: 'read', label: 'Читає' },
                        { value: 'reply', label: 'Відповідає' },
                      ]}
                    />
                  </td>
                  <td className="px-4">
                    {a.clients === 'none' ? (
                      '—'
                    ) : (
                      <Segmented<'all' | 'own'>
                        ariaLabel={`${ROLE_LABEL[r]}: які розмови`}
                        value={a.scope}
                        onChange={(scope) => set({ scope })}
                        options={[
                          { value: 'all', label: 'Усі' },
                          { value: 'own', label: 'Лише свої' },
                        ]}
                      />
                    )}
                  </td>
                  <td className="px-4">
                    {a.clients === 'none' ? (
                      'Внутрішні'
                    ) : (
                      <Segmented<ChatTab>
                        ariaLabel={`${ROLE_LABEL[r]}: перша вкладка`}
                        value={a.first}
                        onChange={(first) => set({ first })}
                        options={[
                          { value: 'clients', label: 'Клієнти' },
                          { value: 'internal', label: 'Внутрішні' },
                        ]}
                      />
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
      <section aria-label="Розподіл розмов" className={card}>
        <h2 className="card-head m-0 text-sm font-semibold">Розподіл розмов</h2>
        <div className="grid grid-cols-3 phone:grid-cols-1 gap-4 p-4">
          <Field label="Є відкрите замовлення">
            <Select value={s.byOrder ? 'manager' : 'default'} onValueChange={(v) => change({ byOrder: v === 'manager' })}>
              <SelectTrigger aria-label="Є відкрите замовлення" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="manager">Менеджер замовлення</SelectItem>
                <SelectItem value="default">Як без замовлення</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Немає замовлення">
            <Select value={s.defaultAssigneeId} onValueChange={(defaultAssigneeId) => change({ defaultAssigneeId })}>
              <SelectTrigger aria-label="Немає замовлення" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {people.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Нагадати, якщо немає відповіді">
            <InputWithUnit unit="хв" inputMode="numeric" aria-label="Нагадати, якщо немає відповіді" value={s.slaMinutes || ''} onChange={(e) => change({ slaMinutes: Number(e.target.value.replace(/\D/g, '')) })} />
          </Field>
        </div>
      </section>
    </>
  )
}

function Events({ s, change }: { s: ChatSettings; change: Change }) {
  return (
    <section className={card}>
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th className={th}>Подія</th>
            {ROLES.map((r) => (
              <th key={r} className={cn(th, 'w-[150px] text-center')}>
                {ROLE_LABEL[r]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {EVENTS.map(([e, label]) => (
            <tr key={e} className="h-11 border-b last:border-b-0">
              <td className="px-4">{label}</td>
              {ROLES.map((r) => (
                <td key={r} className="text-center align-middle">
                  <Switch checked={s.events[e][r]} aria-label={`${label}: ${ROLE_LABEL[r]}`} onCheckedChange={(v) => change({ events: { ...s.events, [e]: { ...s.events[e], [r]: v } } })} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

const APPROVAL = { approved: 'Погоджено', review: 'На перевірці' }
function Replies({ s, change }: { s: ChatSettings; change: Change }) {
  const [edited, setEdited] = useState<ReplyTemplate | null>(null)
  return (
    <>
      <section aria-label="Автовідповідь поза графіком" className={card}>
        <div className="card-head">
          <h2 className="m-0 flex-1 text-sm font-semibold">Автовідповідь поза графіком</h2>
          <Switch checked={s.auto.on} aria-label="Автовідповідь поза графіком" onCheckedChange={(on) => change({ auto: { ...s.auto, on } })} />
        </div>
        <div className="p-4">
          <Field label="Текст">
            <textarea aria-label="Текст автовідповіді" rows={2} value={s.auto.text} onChange={(e) => change({ auto: { ...s.auto, text: e.target.value } })} className={textareaClass} />
          </Field>
        </div>
      </section>
      <section aria-label="Готові відповіді" className={card}>
        <div className="card-head">
          <h2 className="m-0 flex-1 text-sm font-semibold">Готові відповіді</h2>
          <Button variant="outline" size="sm" onClick={() => setEdited({ id: crypto.randomUUID(), name: '', text: '', whatsapp: null })}>
            <Plus />
            Додати
          </Button>
        </div>
        {s.templates.map((t) => (
          <div key={t.id} className="flex min-h-14 items-center gap-3 border-t px-4 py-2 first-of-type:border-t-0">
            <span className="w-[190px] flex-none font-medium">{t.name}</span>
            <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{t.text}</span>
            {t.whatsapp ? (
              <Badge title="Перевірка шаблону WhatsApp" className={cn('rounded-sm', t.whatsapp === 'approved' ? 'bg-success-soft text-success' : 'bg-muted text-muted-foreground')}>
                {APPROVAL[t.whatsapp]}
              </Badge>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
            <Button variant="ghost" size="icon-sm" aria-label={`Змінити: ${t.name}`} title="Змінити" onClick={() => setEdited(t)}>
              <Pencil />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label={`Видалити: ${t.name}`} title="Видалити" onClick={() => change({ templates: s.templates.filter((x) => x.id !== t.id) })}>
              <Trash2 />
            </Button>
          </div>
        ))}
        {s.templates.length === 0 && <p className="m-0 px-4 py-4 text-[13px] text-muted-foreground">Готових відповідей немає</p>}
      </section>
      {edited && (
        <TemplateDialog
          value={edited}
          onClose={() => setEdited(null)}
          onDone={(t) => {
            // an approved text that has changed is checked by Meta again
            const was = s.templates.find((x) => x.id === t.id)
            const next = was?.whatsapp && was.text !== t.text ? { ...t, whatsapp: 'review' as const } : t
            change({ templates: was ? s.templates.map((x) => (x.id === t.id ? next : x)) : [...s.templates, next] })
            setEdited(null)
          }}
        />
      )}
    </>
  )
}

const FEATURES: [AiFeature, string][] = [
  ['draft', 'Пропозиція відповіді'],
  ['summary', 'Підсумок розмови'],
  ['order', 'Замовлення з розмови'],
  ['check', 'Перевірка форми замовлення'],
  ['requisites', 'Реквізити з файлу'],
  ['flags', 'Позначки «Скарга» і «Терміново»'],
]
const Row = ({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex min-h-11 items-center justify-between gap-3 border-t px-4 py-1.5 text-[13px]">
    {label}
    <Switch checked={checked} disabled={disabled} aria-label={label} onCheckedChange={onChange} />
  </label>
)
/** «ШІ» (Chat-Set-AI): what it may do, when it answers by itself, the replaceable model and the log. */
function Ai({ value: ai, onChange }: { value: AiSettings; onChange: (p: Partial<AiSettings>) => void }) {
  const log = useAiLog()
  const auto = (p: Partial<AiSettings['auto']>) => onChange({ auto: { ...ai.auto, ...p } })
  return (
    <>
      <div className="grid grid-cols-3 phone:grid-cols-1 items-start gap-4">
        <section aria-label="Функції ШІ" className={card}>
          <h2 className="card-head m-0 text-sm font-semibold">Функції</h2>
          <div className="[&>label:first-child]:border-t-0">
            {FEATURES.map(([k, label]) => (
              <Row key={k} label={label} checked={ai.features[k]} onChange={(v) => onChange({ features: { ...ai.features, [k]: v } })} />
            ))}
          </div>
        </section>
        <section aria-label="Автовідповіді" className={card}>
          <div className="card-head">
            <h2 className="m-0 flex-1 text-sm font-semibold">Автовідповіді на типові питання</h2>
            <Switch checked={ai.auto.on} aria-label="Автовідповіді на типові питання" onCheckedChange={(on) => auto({ on })} />
          </div>
          <div className="p-4">
            <Field label="Відповідати, якщо менеджер мовчить">
              <InputWithUnit unit="хв" inputMode="numeric" aria-label="Відповідати, якщо менеджер мовчить" disabled={!ai.auto.on} value={ai.auto.minutes || ''} onChange={(e) => auto({ minutes: Number(e.target.value.replace(/\D/g, '')) })} />
            </Field>
          </div>
          {(Object.entries(TOPIC_LABEL) as [AiTopic, string][]).map(([k, label]) => (
            <Row key={k} label={label} disabled={!ai.auto.on} checked={ai.auto.topics[k]} onChange={(v) => auto({ topics: { ...ai.auto.topics, [k]: v } })} />
          ))}
        </section>
        <section aria-label="Модель і тон" className={card}>
          <h2 className="card-head m-0 text-sm font-semibold">Модель і тон</h2>
          <div className="flex flex-col gap-4 p-4">
            <Field label="Модель">
              <Select value={ai.model} onValueChange={(v) => onChange({ model: v as AiModel })}>
                <SelectTrigger aria-label="Модель" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="haiku">Claude Haiku 5.5</SelectItem>
                  <SelectItem value="local">Локальна модель</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {ai.model === 'local' && (
              <Field label="Адреса сервера">
                <Input aria-label="Адреса сервера" value={ai.server} onChange={(e) => onChange({ server: e.target.value })} />
              </Field>
            )}
            <Field label="Тон і правила">
              <textarea aria-label="Тон і правила" rows={4} value={ai.tone} onChange={(e) => onChange({ tone: e.target.value })} className={textareaClass} />
            </Field>
          </div>
        </section>
      </div>
      <section aria-label="Журнал ШІ" className={card}>
        <h2 className="card-head m-0 text-sm font-semibold">Журнал</h2>
        {log.data?.length ? (
          <table className="w-full table-fixed border-collapse text-[13px]">
            <thead>
              <tr className="h-9 border-b text-left text-xs text-muted-foreground">
                <th className="w-[150px] px-4 font-medium">Час</th>
                <th className="w-[150px] px-4 font-medium">Подія</th>
                <th className="w-[180px] px-4 font-medium">Клієнт</th>
                <th className="px-4 font-medium">Текст</th>
              </tr>
            </thead>
            <tbody>
              {log.data.map((r) => (
                <tr key={r.id} className="h-11 border-b last:border-b-0">
                  <td className="num px-4">{formatDateTime(r.at)}</td>
                  <td className="px-4">
                    <Badge className={cn('rounded-sm', r.kind === 'auto' ? 'bg-muted text-muted-foreground' : 'bg-warning-soft text-warning')}>{r.kind === 'auto' ? 'Автовідповідь' : 'Попри перевірку'}</Badge>
                  </td>
                  <td className="truncate px-4">{r.client}</td>
                  <td className="truncate px-4" title={r.text}>
                    {[r.text, r.author].filter(Boolean).join(' · ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="m-0 px-4 py-4 text-[13px] text-muted-foreground">{log.isError ? 'Не вдалося завантажити журнал' : log.data ? 'Записів немає' : 'Завантаження…'}</p>
        )}
      </section>
    </>
  )
}

const VARS: [string, string][] = [
  ['{client}', 'Імʼя'],
  ['{order}', 'Замовлення'],
  ['{sum}', 'Сума'],
  ['{ready}', 'Коли забрати'],
]
function TemplateDialog({ value, onClose, onDone }: { value: ReplyTemplate; onClose: () => void; onDone: (t: ReplyTemplate) => void }) {
  const [t, setT] = useState(value)
  return (
    <Sheet title={value.name ? 'Готова відповідь' : 'Нова готова відповідь'} onClose={onClose} disabled={!t.name.trim() || !t.text.trim()} onSubmit={() => onDone(t)} action="Готово">
      <Field label="Назва">
        <Input autoFocus aria-label="Назва" value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} />
      </Field>
      <Field label="Текст">
        <textarea aria-label="Текст" rows={4} value={t.text} onChange={(e) => setT({ ...t, text: e.target.value })} className={textareaClass} />
      </Field>
      <div role="group" aria-label="Додати в текст" className="flex flex-wrap gap-2">
        {VARS.map(([v, label]) => (
          <Button key={v} type="button" variant="outline" size="sm" onClick={() => setT({ ...t, text: `${t.text}${t.text && !t.text.endsWith(' ') ? ' ' : ''}${v}` })}>
            <Plus />
            {label}
          </Button>
        ))}
      </div>
      <label className="flex items-center gap-3 text-[13px]">
        <Switch checked={t.whatsapp !== null} onCheckedChange={(v) => setT({ ...t, whatsapp: v ? (value.whatsapp ?? 'review') : null })} />
        Шаблон для WhatsApp
      </label>
    </Sheet>
  )
}
