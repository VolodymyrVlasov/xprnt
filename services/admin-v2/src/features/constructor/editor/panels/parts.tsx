import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { moveItem, useSortableList } from '@/lib/useSortableList'
import { cn } from '@/lib/utils'

import { enabledItems, isWorkGroup, optionRows, type SourceIndex } from '../../model/sources'
import type { BindingParam, BindingType, PartParam } from '../../types'
import { groupChips } from '../summary'
import { DefaultName, DragHandle, ItemPicker, NumInput, Pad, Section, SwitchRow } from './chrome'
import { CoatingSection, MaterialSection, OptionsSection } from './groups'

const BINDING_LABEL: Record<BindingType, string> = { staple: 'Скоба', glue: 'Клей', spring: 'Пружина' }

/** one accordion section of the part panel; collapsed shows a summary */
function Acc({ id, open, onToggle, title, summary, children }: { id: string; open: boolean; onToggle: (id: string) => void; title: string; summary: string; children: React.ReactNode }) {
  return (
    <div className="border-b">
      <button type="button" aria-expanded={open} onClick={() => onToggle(id)} className="flex min-h-14 w-full cursor-pointer items-center gap-2 border-none bg-transparent px-5 text-left hover:bg-accent">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-medium">{title}</span>
          {!open && <span className="truncate text-xs text-muted-foreground">{summary}</span>}
        </span>
        {open ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
      </button>
      {open && <div className="border-t">{children}</div>}
    </div>
  )
}

/** Cnst-P-Part: Сторінки · Матеріал · Друк · Покриття of one part of a booklet */
export function PartPanel({ ix, value, onChange }: { ix: SourceIndex; value: PartParam; onChange: (v: PartParam) => void }) {
  const [open, setOpen] = useState<string>('pages')
  const toggle = (id: string) => setOpen((o) => (o === id ? '' : id))
  const materials = enabledItems(ix, value.material.groups)
  const cover = value.type === 'cover'
  const prints = optionRows(ix, 'print', materials, value.print).filter((r) => r.enabled)
  return (
    <>
      <Acc id="pages" open={open === 'pages'} onToggle={toggle} title="Сторінки" summary={value.pages.min === value.pages.max ? `${value.pages.min}` : `${value.pages.min}–${value.pages.max} · крок ${value.pages.step} · ${value.pages.default}`}>
        <Pad>
          {cover ? (
            <span className="text-sm text-muted-foreground">Обкладинка — завжди 4 сторінки</span>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <NumInput label="Мін" unit="стор" value={value.pages.min} onChange={(min) => onChange({ ...value, pages: { ...value.pages, min } })} invalid={value.pages.min > value.pages.max} />
              <NumInput label="Макс" unit="стор" value={value.pages.max} onChange={(max) => onChange({ ...value, pages: { ...value.pages, max } })} invalid={value.pages.min > value.pages.max} />
              <NumInput label="Крок" unit="стор" value={value.pages.step} onChange={(step) => onChange({ ...value, pages: { ...value.pages, step } })} invalid={value.pages.step <= 0} />
              <NumInput label="За замовчуванням" unit="стор" value={value.pages.default} onChange={(d) => onChange({ ...value, pages: { ...value.pages, default: d } })} invalid={value.pages.default < value.pages.min || value.pages.default > value.pages.max} />
            </div>
          )}
        </Pad>
      </Acc>
      <Acc id="material" open={open === 'material'} onToggle={toggle} title="Матеріал" summary={groupChips(ix, value.material.groups).map((c) => c.label).join(', ') || 'не вибрано'}>
        <MaterialSection ix={ix} value={value.material} onChange={(material) => onChange({ ...value, material })} />
      </Acc>
      <Acc id="print" open={open === 'print'} onToggle={toggle} title="Друк" summary={prints.map((r) => r.name).join(', ') || 'немає опцій'}>
        <OptionsSection ix={ix} kind="print" materials={materials} value={value.print} onChange={(print) => onChange({ ...value, print })} />
      </Acc>
      <Acc id="coating" open={open === 'coating'} onToggle={toggle} title="Покриття" summary={value.coating ? 'з матеріалу' : 'немає'}>
        <Pad>
          <SwitchRow
            label="Покриття в цій частині"
            checked={value.coating !== null}
            onChange={(on) => onChange({ ...value, coating: on ? { disabledItemIds: [], order: [], allowDifferentSides: true, defaultItemId: null } : null })}
          />
        </Pad>
        {value.coating && <CoatingSection ix={ix} materials={materials} value={value.coating} onChange={(coating) => onChange({ ...value, coating })} />}
      </Acc>
      {!cover && (
        <Section title="У калькуляторі">
          <Pad>
            <SwitchRow label="Необовʼязкова частина" checked={value.optional} onChange={(optional) => onChange({ ...value, optional })} />
          </Pad>
        </Section>
      )}
    </>
  )
}

/** Cnst-P-Binding: items of the nomenclature with type and page limits; ⋮⋮ order = calculator order */
export function BindingPanel({ ix, value, onChange }: { ix: SourceIndex; value: BindingParam; onChange: (v: BindingParam) => void }) {
  const patch = (id: number, p: Partial<BindingParam['items'][number]>) => onChange({ ...value, items: value.items.map((i) => (i.itemId === id ? { ...i, ...p } : i)) })
  const nameOf = (id: number) => ix.items.get(id)?.name ?? `Позиція #${id} (видалена)`
  const sortable = useSortableList<string>({
    ids: value.items.map((i) => String(i.itemId)),
    label: (id) => nameOf(Number(id)),
    onMove: (id, to) => onChange({ ...value, items: moveItem(value.items, (i) => String(i.itemId) === id, to) }),
  })
  return (
    <Section
      title="Позиції номенклатури"
      action={
        <ItemPicker
          ix={ix}
          taken={value.items.map((i) => i.itemId)}
          accept={isWorkGroup(ix)}
          onPick={(itemId) => onChange({ ...value, items: [...value.items, { itemId, enabled: true, type: 'staple', minPages: 8, maxPages: 64, multiple: 4 }] })}
        />
      }
    >
      {!value.items.length && <p className="m-0 px-5 py-4 text-sm text-muted-foreground">Додайте позицію номенклатури</p>}
      {value.items.map((b) => {
        const id = String(b.itemId)
        const name = nameOf(b.itemId)
        return (
          <div key={id} {...sortable.itemProps(id)} className={cn('flex flex-col gap-2 border-b py-2 pr-5 pl-3 last:border-b-0', sortable.isDragging(id) && 'opacity-50', sortable.isOver(id) && 'shadow-[inset_0_2px_0_var(--primary)]')}>
            <div className="flex items-center gap-2 text-sm">
              <DragHandle {...sortable.handleProps(id)} />
              <DefaultName name={name} on={value.defaultItemId === b.itemId} enabled={b.enabled} onClick={() => onChange({ ...value, defaultItemId: b.itemId })} />
              <Switch checked={b.enabled} aria-label={name} onCheckedChange={(enabled) => patch(b.itemId, { enabled })} />
            </div>
            {b.enabled && (
              <div className="grid grid-cols-4 gap-3 pb-1 pl-7">
                <Field label="Тип">
                  <Select value={b.type} onValueChange={(t) => patch(b.itemId, { type: t as BindingType })}>
                    <SelectTrigger className="w-full" aria-label="Тип скріплення">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(BINDING_LABEL) as BindingType[]).map((t) => (
                        <SelectItem key={t} value={t}>
                          {BINDING_LABEL[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <NumInput label="Мін, стор" value={b.minPages} onChange={(minPages) => patch(b.itemId, { minPages })} invalid={b.minPages > b.maxPages} />
                <NumInput label="Макс, стор" value={b.maxPages} onChange={(maxPages) => patch(b.itemId, { maxPages })} invalid={b.minPages > b.maxPages} />
                <NumInput label="Кратність" value={b.multiple} min={1} onChange={(multiple) => patch(b.itemId, { multiple })} />
              </div>
            )}
          </div>
        )
      })}
      <span className="sr-only" aria-live="polite">
        {sortable.announce}
      </span>
    </Section>
  )
}
