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
import { ROLE_LABEL, ROLES } from '@/lib/permissions'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { useChatContext, useChatSettings, useSaveChatSettings } from './api'
import { Sheet } from './dialogs'
import type { ChatEvent, ChatPerson, ChatSettings, ChatTab, ClientAccess, ReplyTemplate } from './types'
import { textareaClass } from './view'

type Tab = 'access' | 'events' | 'replies'
const TABS: { value: Tab; label: string }[] = [
  { value: 'access', label: 'Доступ' },
  { value: 'events', label: 'Сповіщення' },
  { value: 'replies', label: 'Відповіді' },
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
  ['unknown_payment', 'Нерозпізнана оплата'],
  ['preflight', 'Помилка префлайту'],
  ['breakdown', 'Поломка обладнання'],
  ['module', 'Модуль не відповідає'],
  ['new_order', 'Нове замовлення з сайту'],
]
const failed = (e: unknown) => toast.error((e as Error).message)
const card = 'overflow-hidden rounded-lg border bg-card'
const th = 'h-10 border-b bg-muted px-4 text-left text-[13px] font-medium text-muted-foreground'

/** Система → Налаштування → «Чати» (Chat-Set-Access, Chat-Set-Events, Chat-Set-Replies); channels and AI are in «Модулі». */
export function ChatSettingsPage() {
  usePageTitle('Налаштування чатів')
  if (useCurrentUser().role.role !== 'admin') return <ForbiddenPage />
  return <Settings />
}

function Settings() {
  const [tab, setTab] = useState<Tab>('access')
  const saved = useChatSettings()
  const people = useChatContext().data?.people ?? []
  const save = useSaveChatSettings()
  const [draft, setDraft] = useState<Partial<ChatSettings>>({})
  const s = saved.data && { ...saved.data, ...draft }
  const dirty = saved.data !== undefined && (Object.keys(draft) as (keyof ChatSettings)[]).some((k) => JSON.stringify(draft[k]) !== JSON.stringify(saved.data[k]))
  const change = (p: Partial<ChatSettings>) => setDraft((d) => ({ ...d, ...p }))
  return (
    <div className="flex flex-col gap-4 pb-6">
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
      ) : tab === 'access' ? (
        <Access s={s} people={people} change={change} />
      ) : tab === 'events' ? (
        <Events s={s} change={change} />
      ) : (
        <Replies s={s} change={change} />
      )}
    </div>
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
