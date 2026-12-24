import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

import { enabledItems, groupItems, optionRows, type SourceIndex } from '../../model/sources'
import type { BindingParam, BindingType, PartParam } from '../../types'
import { groupChips } from '../summary'
import { DefaultSlot, NumInput, Pad, Section, SwitchRow } from './chrome'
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
              <NumInput label="Мін" value={value.pages.min} onChange={(min) => onChange({ ...value, pages: { ...value.pages, min } })} invalid={value.pages.min > value.pages.max} />
              <NumInput label="Макс" value={value.pages.max} onChange={(max) => onChange({ ...value, pages: { ...value.pages, max } })} invalid={value.pages.min > value.pages.max} />
              <NumInput label="Крок" value={value.pages.step} onChange={(step) => onChange({ ...value, pages: { ...value.pages, step } })} invalid={value.pages.step <= 0} />
              <NumInput label="За замовчуванням" value={value.pages.default} onChange={(d) => onChange({ ...value, pages: { ...value.pages, default: d } })} invalid={value.pages.default < value.pages.min || value.pages.default > value.pages.max} />
            </div>
          )}
          <span className="text-xs text-muted-foreground">Кратність перевіряє ще й вибране скріплення (скоба — 4).</span>
          {!cover && <SwitchRow label="Необовʼязкова частина" hint="У калькуляторі — перемикач частини, за замовчуванням вимкнено" checked={value.optional} onChange={(optional) => onChange({ ...value, optional })} />}
        </Pad>
      </Acc>
      <Acc id="material" open={open === 'material'} onToggle={toggle} title="Матеріал" summary={groupChips(ix, value.material.groups).map((c) => c.label).join(', ') || 'не вибрано'}>
        <MaterialSection ix={ix} value={value.material} onChange={(material) => onChange({ ...value, material })} />
      </Acc>
      <Acc id="print" open={open === 'print'} onToggle={toggle} title="Друк" summary={prints.map((r) => r.name).join(', ') || 'немає опцій'}>
        <OptionsSection ix={ix} kind="print" materials={materials} value={value.print} onChange={(print) => onChange({ ...value, print })} />
      </Acc>
      <Acc id="coating" open={open === 'coating'} onToggle={toggle} title="Покриття" summary={value.coating ? 'з матеріалу' : 'без покриття'}>
        <Pad>
          <SwitchRow
            label="Покриття в цій частині"
            checked={value.coating !== null}
            onChange={(on) => onChange({ ...value, coating: on ? { disabledItemIds: [], order: [], allowDifferentSides: true, defaultItemId: null } : null })}
          />
        </Pad>
        {value.coating && <CoatingSection ix={ix} materials={materials} value={value.coating} onChange={(coating) => onChange({ ...value, coating })} />}
      </Acc>
    </>
  )
}

/** Cnst-P-Binding: the «Скріплення» group items with type and page limits */
export function BindingPanel({ ix, value, onChange }: { ix: SourceIndex; value: BindingParam; onChange: (v: BindingParam) => void }) {
  const patch = (id: number, p: Partial<BindingParam['items'][number]>) => onChange({ ...value, items: value.items.map((i) => (i.itemId === id ? { ...i, ...p } : i)) })
  const candidates = ix.src.groups.filter((g) => /скріплен/i.test(g.name)).flatMap((g) => groupItems(ix, g.id)).filter((i) => !value.items.some((x) => x.itemId === i.id))
  return (
    <>
      <Section title="Варіанти">
        {value.items.map((b) => {
          const name = ix.items.get(b.itemId)?.name ?? `Позиція #${b.itemId} (видалена)`
          return (
            <div key={b.itemId} className="flex flex-col gap-3 border-b px-5 py-3 last:border-b-0">
              <div className="flex items-center gap-2 text-sm">
                <span className={cn('flex-1 font-medium', !b.enabled && 'font-normal text-muted-foreground')}>{name}</span>
                <DefaultSlot on={value.defaultItemId === b.itemId} label={name} onClick={() => b.enabled && onChange({ ...value, defaultItemId: b.itemId })} />
                <Switch checked={b.enabled} aria-label={name} onCheckedChange={(enabled) => patch(b.itemId, { enabled })} />
              </div>
              {b.enabled && (
                <div className="grid grid-cols-4 gap-3">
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
                  <NumInput label="Мін" value={b.minPages} onChange={(minPages) => patch(b.itemId, { minPages })} invalid={b.minPages > b.maxPages} />
                  <NumInput label="Макс" value={b.maxPages} onChange={(maxPages) => patch(b.itemId, { maxPages })} invalid={b.minPages > b.maxPages} />
                  <NumInput label="Кратність" value={b.multiple} min={1} onChange={(multiple) => patch(b.itemId, { multiple })} />
                </div>
              )}
            </div>
          )
        })}
        {candidates.length > 0 && (
          <div className="px-5 py-2">
            {candidates.map((i) => (
              <Button key={i.id} variant="ghost" size="sm" onClick={() => onChange({ ...value, items: [...value.items, { itemId: i.id, enabled: true, type: 'staple', minPages: 8, maxPages: 64, multiple: 4 }] })}>
                <Plus />
                {i.name}
              </Button>
            ))}
          </div>
        )}
      </Section>
      <p className="m-0 px-5 py-3 text-xs text-muted-foreground">Тип визначає розкладку в коді: скоба — розвороти по 4 сторінки; клей — листи й обкладинка з корінцем; пружина — листи й дві обкладинки. Мін / макс — сторінок блоку зі вставкою.</p>
    </>
  )
}
