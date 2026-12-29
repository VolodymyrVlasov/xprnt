import { Check, Pencil } from 'lucide-react'
import { useRef, useState } from 'react'

import { FormDialog } from '@/components/shared/FormDialog'
import { TimeInput } from '@/components/shared/TimeInput'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { textareaClass } from '@/features/chats/view'
import { Card } from '@/features/money/parts'
import { usePageTitle } from '@/lib/usePageTitle'

import { useMessageSettings, useSaveMessages } from './api'
import { EVENT_KEYS, EVENTS, fillMessage, messagesError, MODE_LABEL, SAMPLE, templateError, VAR_LABEL, varsOf } from './model'
import { Pick } from './Pick'
import { useModuleOn } from '@/features/modules/api'
import { SaveBar, SettingsPage } from './SettingsShell'
import { HEAD, ROW } from './table'
import type { MessageSettings, MessageTemplate, MessageVar } from './types'
import { useDraft } from './useDraft'

const SPARE = [
  { value: 'email', label: 'E-mail' },
  { value: 'sms', label: 'SMS' },
] as const

/** «Налаштування» → «Повідомлення» (/system/settings/messages, Set-Messages, Set-Messages-Edit) */
export function MessagesPage() {
  usePageTitle('Налаштування: повідомлення')
  const saved = useMessageSettings().data
  const save = useSaveMessages()
  const moduleOn = useModuleOn()
  // the chosen way stays in the list even if its module is off
  const spare = (chosen: string) => SPARE.filter((x) => x.value === chosen || moduleOn(x.value))
  const { value: s, dirty, up, reset } = useDraft(saved)
  const [edit, setEdit] = useState<MessageTemplate | null>(null)
  const put = (t: MessageTemplate) => up((v) => ({ ...v, templates: v.templates.map((x) => (x.event === t.event ? t : x)) }))
  const set = (p: Partial<MessageSettings>) => up((v) => ({ ...v, ...p }))
  return (
    <SettingsPage tab="messages" ready={Boolean(s)} bar={<SaveBar name="Повідомлення" dirty={dirty} error={Boolean(s && messagesError(s))} save={() => save(s!)} reset={reset} />}>
      {s && (
        <>
          <Card title="Тексти">
            <table className="tbl w-full table-fixed border-collapse text-sm">
              <thead>
                <tr className={HEAD}>
                  <th className="w-52">Подія</th>
                  <th className="w-48">Надсилання</th>
                  <th>Текст</th>
                  <th className="w-14" aria-label="Дії" />
                </tr>
              </thead>
              <tbody>
                {EVENT_KEYS.map((event) => {
                  const t = s.templates.find((x) => x.event === event)!
                  const { label, modes } = EVENTS[event]
                  return (
                    <tr key={event} className={`${ROW} [&>td]:h-14`}>
                      <td className="truncate font-medium">{label}</td>
                      <td>
                        <Pick bare label={`Надсилання: ${label}`} value={t.mode} options={modes.map((m) => ({ value: m, label: MODE_LABEL[m] }))} onPick={(mode) => put({ ...t, mode })} />
                      </td>
                      <td className="truncate text-muted-foreground" title={t.text}>
                        {t.text}
                      </td>
                      <td>
                        <Button size="icon-sm" variant="ghost" aria-label={`Змінити: ${label}`} onClick={() => setEdit(t)}>
                          <Pencil />
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Card>
          <div className="grid flex-none grid-cols-2 phone:grid-cols-1 items-start gap-4">
            <Card title="Куди">
              <div className="flex flex-col gap-4 p-4">
                <Pick label="Спершу" value={s.first} options={[{ value: 'last', label: 'Канал останнього звʼязку' }, ...spare(s.first)]} onPick={(first) => set({ first })} />
                <Pick label="Якщо туди не можна" value={s.spare} options={spare(s.spare)} onPick={(spare) => set({ spare })} />
              </div>
            </Card>
            <Card title="Коли">
              <div className="grid grid-cols-2 gap-3 p-4">
                <Field label="Автоматичні з">
                  <TimeInput aria-label="Автоматичні з" value={s.from} onChange={(from) => set({ from })} />
                </Field>
                <Field label="до" error={s.from >= s.till ? 'Має бути пізніше за початок' : undefined}>
                  <TimeInput aria-label="Автоматичні до" aria-invalid={s.from >= s.till || undefined} value={s.till} onChange={(till) => set({ till })} />
                </Field>
              </div>
            </Card>
          </div>
        </>
      )}
      {edit && <TextDialog template={edit} onDone={(t) => (put(t), setEdit(null))} onClose={() => setEdit(null)} />}
    </SettingsPage>
  )
}

function TextDialog({ template, onDone, onClose }: { template: MessageTemplate; onDone: (t: MessageTemplate) => void; onClose: () => void }) {
  const [text, setText] = useState(template.text)
  const box = useRef<HTMLTextAreaElement>(null)
  const wrong = templateError({ ...template, text })
  const insert = (v: MessageVar) => {
    const el = box.current!
    const [a, b] = [el.selectionStart, el.selectionEnd]
    const put = `{${v}}`
    setText(text.slice(0, a) + put + text.slice(b))
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(a + put.length, a + put.length)
    })
  }
  return (
    <FormDialog title={EVENTS[template.event].label} onClose={onClose} action={{ label: 'Готово', icon: <Check />, disabled: Boolean(wrong), run: async () => onDone({ ...template, text: text.trim() }) }}>
      <Field label="Текст" error={wrong ?? undefined}>
        <textarea ref={box} autoFocus rows={text.split('\n').length > 4 ? 12 : 4} maxLength={2000} aria-label="Текст" aria-invalid={Boolean(wrong) || undefined} className={textareaClass} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-1.5">
        {varsOf(template.event).map((v) => (
          <Button key={v} size="sm" variant="outline" onClick={() => insert(v)}>
            {VAR_LABEL[v]}
          </Button>
        ))}
      </div>
      <Field label="Приклад" plain>
        <p className="num m-0 max-h-60 overflow-auto rounded-md bg-muted px-3.5 py-3 text-sm break-words whitespace-pre-wrap">{fillMessage(text, SAMPLE).text}</p>
      </Field>
    </FormDialog>
  )
}
