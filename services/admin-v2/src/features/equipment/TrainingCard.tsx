import { FileText, Link2, Plus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Grip, NomCard, SortableRows } from '@/features/nomenclature/parts'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'

import { uploadFile } from './api'
import type { TrainingMaterial } from './types'

const FILE_EXT = /\.(pdf|docx|jpe?g|png|mp4)$/i
const FILE_MAX = 200 * 1024 * 1024
const DISABLED = 'disabled:bg-background disabled:text-muted-foreground'

const size = (b?: number) => (b === undefined ? '' : b >= 1024 * 1024 ? `${Math.round(b / 1024 / 1024)} МБ` : `${Math.max(1, Math.round(b / 1024))} КБ`)
const href = (m: TrainingMaterial) => (m.type === 'link' ? (m.url && !/^https?:\/\//.test(m.url) ? `https://${m.url}` : m.url) : m.url)
/** «youtu.be/…» — the link field shows the host and an ellipsis (Equip-Card) */
const short = (url = '') => {
  const s = url.replace(/^https?:\/\//, '')
  const i = s.indexOf('/')
  return i > 0 && i < s.length - 1 ? `${s.slice(0, i + 1)}…` : s
}

/**
 * «Матеріали для навчання»: sortable rows ⋮⋮ · icon (opens the material in a new tab) · Назва · Посилання | Файл · ✕;
 * «+ Посилання», «+ Файл» (PDF, DOCX, JPG, PNG, MP4 ≤ 200 МБ). Everyone can open them; admin edits.
 */
export function TrainingCard({ items, onChange, canEdit }: { items: TrainingMaterial[]; onChange: (m: TrainingMaterial[]) => void; canEdit: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const up = (id: string, p: Partial<TrainingMaterial>) => onChange(items.map((m) => (m.id === id ? { ...m, ...p } : m)))

  const addFiles = async (files: FileList | null) => {
    const added: TrainingMaterial[] = []
    for (const f of Array.from(files ?? [])) {
      if (!FILE_EXT.test(f.name)) {
        toast.error(`«${f.name}» — лише PDF, DOCX, JPG, PNG або MP4`)
        continue
      }
      if (f.size > FILE_MAX) {
        toast.error(`«${f.name}» більше 200 МБ`)
        continue
      }
      try {
        const res = await uploadFile(f)
        added.push({ id: crypto.randomUUID(), type: 'file', title: f.name.replace(/\.[^.]+$/, ''), fileId: res.id, fileName: f.name, size: f.size, url: res.url })
      } catch (e) {
        toast.error(`Не вдалося завантажити «${f.name}»`, { description: e instanceof ApiError ? e.detail : undefined })
      }
    }
    if (added.length) onChange([...items, ...added])
  }

  return (
    <NomCard
      title={
        <>
          Матеріали для навчання
          {items.length > 0 && <span className="num inline-flex h-[18px] min-w-5 items-center justify-center rounded-full bg-foreground/8 px-1.5 text-[11px] font-medium text-muted-foreground">{items.length}</span>}
        </>
      }
      bodyClassName="gap-0 px-4 pt-1.5 pb-2"
    >
      <SortableRows ids={items.map((m) => m.id)} onReorder={(ids) => onChange(ids.map((id) => items.find((m) => m.id === id)!))}>
        {(id, h) => {
          const m = items.find((x) => x.id === id)!
          const Icon = m.type === 'link' ? Link2 : FileText
          const url = href(m)
          return (
            <div className="grid grid-cols-[14px_20px_minmax(0,1fr)_minmax(0,1fr)_32px] items-end gap-2 py-1.5">
              <span className="flex h-10 items-center">{canEdit && <Grip h={h} label={`Перемістити «${m.title}»`} />}</span>
              <button
                type="button"
                aria-label={`Відкрити «${m.title || 'матеріал'}»`}
                disabled={!url}
                onClick={() => url && window.open(url, '_blank', 'noopener')}
                className="flex h-10 cursor-pointer items-center justify-center border-none bg-transparent p-0 text-muted-foreground hover:text-foreground disabled:cursor-default"
              >
                <Icon className="size-4" />
              </button>
              <Field label="Назва">
                <Input value={m.title} disabled={!canEdit} onChange={(e) => up(id, { title: e.target.value })} className={cn('pl-2.5', DISABLED)} />
              </Field>
              {m.type === 'link' ? (
                <Field label="Посилання">
                  <LinkInput value={m.url ?? ''} disabled={!canEdit} onChange={(url) => up(id, { url })} />
                </Field>
              ) : (
                <Field label="Файл">
                  <div className="relative">
                    <Input value={m.fileName ?? ''} disabled readOnly className="pr-14 pl-2.5 disabled:bg-background disabled:text-foreground" />
                    <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">{size(m.size)}</span>
                  </div>
                </Field>
              )}
              <span className="flex h-10 items-center justify-center">
                {canEdit && (
                  <Button variant="ghost" size="icon-sm" aria-label={`Прибрати «${m.title}»`} onClick={() => onChange(items.filter((x) => x.id !== id))}>
                    <X />
                  </Button>
                )}
              </span>
            </div>
          )
        }}
      </SortableRows>
      {canEdit && (
        <div className="flex gap-2 pt-1">
          <Button variant="ghost" size="sm" className="font-medium text-primary hover:text-primary" onClick={() => onChange([...items, { id: crypto.randomUUID(), type: 'link', title: '', url: '' }])}>
            <Plus />
            Посилання
          </Button>
          <Button variant="ghost" size="sm" className="font-medium text-primary hover:text-primary" onClick={() => input.current?.click()}>
            <Plus />
            Файл
          </Button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            accept=".pdf,.docx,.jpg,.jpeg,.png,.mp4"
            onChange={(e) => {
              void addFiles(e.target.files)
              e.target.value = ''
            }}
          />
        </div>
      )}
    </NomCard>
  )
}

/** Shows «youtu.be/…» until focused (Equip-Card), the full URL while editing. */
function LinkInput({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled: boolean }) {
  const [focused, setFocused] = useState(false)
  return (
    <Input
      value={focused ? value : short(value)}
      placeholder="https://"
      disabled={disabled}
      title={value}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(e) => onChange(e.target.value)}
      className={cn('pl-2.5', DISABLED)}
    />
  )
}
