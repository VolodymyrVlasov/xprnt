import { Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { textareaClass } from '@/features/chats/view'
import { attempt } from '@/features/money/form'
import { Card, Chip } from '@/features/money/parts'

import { useRemoveProcess, useSaveProcess } from './api'
import { Topic } from './TopicBody'
import type { OpenQuestion, Process } from './types'

/** a process as the others read it (Help-Process); the admin may change it */
export function ProcessCard({ p, admin, onEdit, onRemoved }: { p: Process; admin: boolean; onEdit: () => void; onRemoved: () => void }) {
  const [asking, setAsking] = useState(false)
  const remove = useRemoveProcess()
  return (
    <Card
      title={p.title}
      actions={
        admin && (
          <span className="flex items-center gap-1">
            {!p.published && <Chip className="bg-warning-soft text-warning">Чернетка</Chip>}
            <Button variant="ghost" size="icon-sm" aria-label="Змінити" title="Змінити" onClick={onEdit}>
              <Pencil />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Видалити" title="Видалити" onClick={() => setAsking(true)}>
              <Trash2 />
            </Button>
          </span>
        )
      }
    >
      <div className="p-4 text-sm">
        <Topic t={{ title: p.title, intro: '', sections: p.sections }} />
      </div>
      {asking && (
        <FormDialog
          title={`Видалити «${p.title}»?`}
          width={440}
          onClose={() => setAsking(false)}
          action={{ label: 'Видалити', icon: <Trash2 />, destructive: true, run: () => attempt('Не видалено')(remove.mutateAsync(p.id), onRemoved) }}
        />
      )}
    </Card>
  )
}

interface Row {
  id: number
  h: string
  text: string
}

/** Help-Process-Edit: a part is a heading and lines, one line is one item of the list */
export function ProcessForm({ p, question, onDone, onCancel }: { p?: Process; question?: OpenQuestion; onDone: (saved: Process) => void; onCancel: () => void }) {
  const next = useRef(p?.sections.length ?? 1)
  const passing = useRef(false)
  const [start] = useState(() => ({ title: p?.title ?? question?.text.replace(/[?\s]+$/, '') ?? '', published: p?.published ?? true, rows: p?.sections.map((s, id): Row => ({ id, h: s.h, text: s.items.join('\n') })) ?? [{ id: 0, h: '', text: '' }] }))
  const [v, setV] = useState(start)
  const save = useSaveProcess()
  const dirty = JSON.stringify(v) !== JSON.stringify(start)
  const row = (id: number, c: Partial<Row>) => setV({ ...v, rows: v.rows.map((r) => (r.id === id ? { ...r, ...c } : r)) })
  const filled = v.rows.filter((r) => r.h.trim() || r.text.trim())
  const ready = v.title.trim() && filled.length > 0 && filled.every((r) => r.h.trim() && r.text.trim())
  const run = () => {
    passing.current = true
    return attempt('Не збережено')(save.mutateAsync({ id: p?.id ?? null, title: v.title, published: v.published, sections: filled.map((r) => ({ h: r.h, items: r.text.split('\n') })), questionId: question?.id }), (saved) => {
      toast.success('Збережено')
      onDone(saved)
    }).finally(() => (passing.current = false))
  }
  return (
    <>
      <div className="flex flex-none items-center gap-2">
        <Button disabled={!dirty || !ready || save.isPending} aria-busy={save.isPending || undefined} onClick={() => void run()}>
          <Save />
          Зберегти
        </Button>
        <Button variant="outline" disabled={save.isPending} onClick={onCancel}>
          <X />
          Скасувати
        </Button>
      </div>
      <Card title={p ? p.title : 'Новий процес'}>
        <div className="flex flex-col gap-4 p-4">
          <Field label="Назва" htmlFor="process-title">
            <Input id="process-title" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
          </Field>
          <label className="flex min-h-10 cursor-pointer items-center justify-between gap-3 text-sm">
            Опубліковано
            <Switch checked={v.published} aria-label="Опубліковано" onCheckedChange={(published) => setV({ ...v, published })} />
          </label>
        </div>
        {v.rows.map((r, i) => (
          <section key={r.id} aria-label={`Частина ${i + 1}`} className="flex flex-col gap-3 border-t p-4">
            <div className="flex items-end gap-2">
              <Field label="Заголовок" htmlFor={`part-${r.id}`} className="flex-1">
                <Input id={`part-${r.id}`} value={r.h} onChange={(e) => row(r.id, { h: e.target.value })} />
              </Field>
              <Button variant="outline" size="icon" className="size-10" aria-label={`Прибрати частину ${i + 1}`} title="Прибрати частину" disabled={v.rows.length === 1} onClick={() => setV({ ...v, rows: v.rows.filter((x) => x !== r) })}>
                <Trash2 />
              </Button>
            </div>
            <Field label="Текст, кожен пункт з нового рядка" htmlFor={`text-${r.id}`}>
              <textarea id={`text-${r.id}`} rows={Math.max(4, r.text.split('\n').length + 1)} value={r.text} onChange={(e) => row(r.id, { text: e.target.value })} className={textareaClass} />
            </Field>
          </section>
        ))}
        <div className="border-t p-4">
          <Button variant="outline" onClick={() => setV({ ...v, rows: [...v.rows, { id: next.current++, h: '', text: '' }] })}>
            <Plus />
            Додати частину
          </Button>
        </div>
      </Card>
      <LeaveGuard dirty={dirty} passing={passing} name={p?.title ?? 'Новий процес'} />
    </>
  )
}
