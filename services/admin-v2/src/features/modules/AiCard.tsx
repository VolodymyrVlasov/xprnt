import { useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { TOPIC_LABEL } from '@/features/chats/ai'
import type { AiFeature, AiSettings, AiTopic } from '@/features/chats/aiTypes'
import { useAiLog, useChatSettings, useSaveChatSettings } from '@/features/chats/api'
import { textareaClass } from '@/features/chats/view'
import { Card } from '@/features/money/parts'
import { Toggle } from '@/features/money/PayDialog'
import { useDraft } from '@/features/settings/useDraft'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useModuleKeys, useRefreshModules, useSaveKey } from './api'
import { ModuleBar } from './ModuleBar'

const FEATURES: [AiFeature, string][] = [
  ['draft', 'Пропозиція відповіді'],
  ['summary', 'Підсумок розмови'],
  ['order', 'Замовлення з розмови'],
  ['check', 'Перевірка форми замовлення'],
  ['requisites', 'Реквізити з файлу'],
  ['flags', 'Позначки «Скарга» і «Терміново»'],
  ['invoices', 'Розпізнавання накладних'],
  ['help', 'Відповіді в «Довідці»'],
]

/** «ШІ» (Mod-AI): the provider and its key, what it may do, when it answers by itself, the log */
export function AiCard() {
  const saved = useChatSettings().data?.ai
  const keyEnd = useModuleKeys().data?.ai.keyEnd
  const [key, setKey] = useState('')
  const d = useDraft<AiSettings>(saved)
  const saveSettings = useSaveChatSettings()
  const saveKey = useSaveKey()
  const refresh = useRefreshModules()
  const ai = d.value
  if (!ai || keyEnd === undefined) return <Skeleton className="h-96 rounded-lg" />
  const up = (p: Partial<AiSettings>) => d.up((x) => ({ ...x, ...p }))
  const auto = (p: Partial<AiSettings['auto']>) => up({ auto: { ...ai.auto, ...p } })
  const reset = () => (d.reset(), setKey(''))
  const save = async () => {
    if (key.trim()) await saveKey.mutateAsync({ id: 'ai', key })
    if (d.dirty) await saveSettings.mutateAsync({ ai })
    await refresh()
  }
  return (
    <>
      <ModuleBar name="ШІ" dirty={d.dirty || Boolean(key.trim())} save={save} reset={reset} />
      <div className="grid flex-none grid-cols-2 items-start gap-4 phone:grid-cols-1">
        <Card title="Підключення">
          <div className="flex flex-col gap-4 p-4">
            <Field label="Постачальник">
              <Select value={ai.model === 'local' ? 'local' : 'claude'} onValueChange={(v) => up({ model: v === 'local' ? 'local' : 'haiku' })}>
                <SelectTrigger aria-label="Постачальник" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="claude">Claude</SelectItem>
                  <SelectItem value="local">Локальна модель</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {ai.model === 'local' ? (
              <Field label="Адреса сервера">
                <Input aria-label="Адреса сервера" value={ai.server} onChange={(e) => up({ server: e.target.value })} />
              </Field>
            ) : (
              <>
                {/* the saved key never comes back: only its end is shown */}
                <Field label="Ключ API">
                  <Input type="password" autoComplete="off" aria-label="Ключ API" placeholder={keyEnd ? `••••••••••••${keyEnd}` : undefined} value={key} onChange={(e) => setKey(e.target.value)} />
                </Field>
                <Field label="Модель">
                  <Select value={ai.model}>
                    <SelectTrigger aria-label="Модель" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="haiku">Claude Haiku 5.5</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </>
            )}
            <Field label="Тон і правила">
              <textarea aria-label="Тон і правила" rows={4} value={ai.tone} onChange={(e) => up({ tone: e.target.value })} className={textareaClass} />
            </Field>
          </div>
        </Card>
        <Card title="Функції">
          <div className="flex flex-col gap-4 p-4">
            {FEATURES.map(([k, label]) => (
              <Toggle key={k} label={label} on={ai.features[k]} onChange={(v) => up({ features: { ...ai.features, [k]: v } })} />
            ))}
          </div>
        </Card>
      </div>
      <Card title="Автовідповіді на типові питання" actions={<Switch checked={ai.auto.on} aria-label="Автовідповіді на типові питання" onCheckedChange={(on) => auto({ on })} />}>
        <div className="grid grid-cols-2 gap-4 p-4 phone:grid-cols-1">
          <Field label="Відповідати, якщо менеджер мовчить">
            <InputWithUnit unit="хв" inputMode="numeric" aria-label="Відповідати, якщо менеджер мовчить" disabled={!ai.auto.on} value={ai.auto.minutes || ''} onChange={(e) => auto({ minutes: Number(e.target.value.replace(/\D/g, '')) })} />
          </Field>
          <span className="phone:hidden" />
          {(Object.entries(TOPIC_LABEL) as [AiTopic, string][]).map(([k, label]) => (
            <Toggle key={k} label={label} disabled={!ai.auto.on} on={ai.auto.topics[k]} onChange={(v) => auto({ topics: { ...ai.auto.topics, [k]: v } })} />
          ))}
        </div>
      </Card>
    </>
  )
}

/** the last card of the module, under «Де працює» */
export function AiLog() {
  const log = useAiLog()
  return (
      <section aria-label="Журнал ШІ" className="flex-none overflow-hidden rounded-lg border bg-card">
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
  )
}
