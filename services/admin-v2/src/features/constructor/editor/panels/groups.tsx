import { ChevronDown, ChevronRight, Lock, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DefaultMark, Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { formatInt } from '@/lib/format'
import { moveItem, useSortableList } from '@/lib/useSortableList'
import { cn } from '@/lib/utils'

import { available, coatingRows, groupItems, optionRows, type SourceIndex, unitOf } from '../../model/sources'
import type { CoatingConfig, GroupRef, MaterialConfig, OptionsConfig, Per, SourceItem, WorkGroup } from '../../types'
import { CountOf, DefaultSlot, DragHandle, GroupPicker, NumInput, Pad, Section, SwitchRow } from './chrome'

const NONE = '__none'
const hasFormat = (i: SourceItem) => i.sizes.length > 0 || i.rollWidths.length > 0
/** materials: groups of items with a sheet format or a roll width */
const isMaterialGroup = (ix: SourceIndex) => (id: string) => groupItems(ix, id).some(hasFormat)
/** post-press / customisation: works and services — no format */
const isWorkGroup = (ix: SourceIndex) => (id: string) => {
  const items = groupItems(ix, id)
  return items.length > 0 && !items.some(hasFormat) && !(ix.groups.get(id)?.attributes.length ?? 0)
}

/** a group header row: ⋮⋮ · chevron · name · «5 з 6» · ✕ */
function GroupRow({ name, on, total, open, onToggle, onRemove, handle, extra }: { name: string; on: number; total: number; open: boolean; onToggle: () => void; onRemove: () => void; handle: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <div className="flex min-h-11 items-center gap-1.5 border-b pr-3 pl-3">
      {handle}
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-none bg-transparent p-0 py-2 text-left text-sm font-medium">
        {open ? <ChevronDown className="size-4 flex-none text-muted-foreground" /> : <ChevronRight className="size-4 flex-none text-muted-foreground" />}
        <span className="truncate">{name}</span>
        <CountOf on={on} total={total} />
        {extra}
      </button>
      <Button variant="ghost" size="icon-sm" aria-label={`Прибрати групу «${name}»`} onClick={onRemove}>
        <X />
      </Button>
    </div>
  )
}

/** groups of nomenclature with exclusions; ⋮⋮ order = calculator order */
function GroupList<G extends GroupRef>({
  ix,
  groups,
  onChange,
  single,
  renderItem,
  renderFooter,
}: {
  ix: SourceIndex
  groups: G[]
  onChange: (g: G[]) => void
  /** one group open at a time */
  single?: boolean
  renderItem?: (item: SourceItem, g: G) => React.ReactNode
  renderFooter?: (g: G) => React.ReactNode
}) {
  const [open, setOpen] = useState<string[]>(groups.length === 1 ? [groups[0].groupId] : [])
  const sortable = useSortableList<string>({
    ids: groups.map((g) => g.groupId),
    label: (id) => ix.groups.get(id)?.name ?? id,
    onMove: (id, to) => onChange(moveItem(groups, (g) => g.groupId === id, to)),
  })
  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : single ? [id] : [...o, id]))
  const patch = (id: string, p: Partial<G>) => onChange(groups.map((g) => (g.groupId === id ? { ...g, ...p } : g)))
  if (!groups.length) return <p className="m-0 px-5 py-4 text-sm text-muted-foreground">Додайте групу номенклатури</p>
  return (
    <div>
      {groups.map((g) => {
        const items = groupItems(ix, g.groupId)
        const on = items.filter((i) => !g.excludedItemIds.includes(i.id)).length
        const isOpen = open.includes(g.groupId)
        return (
          <div key={g.groupId} {...sortable.itemProps(g.groupId)} className={cn(sortable.isDragging(g.groupId) && 'opacity-50', sortable.isOver(g.groupId) && 'shadow-[inset_0_2px_0_var(--primary)]')}>
            <GroupRow
              name={ix.groups.get(g.groupId)?.name ?? 'Група видалена з номенклатури'}
              on={on}
              total={items.length}
              open={isOpen}
              onToggle={() => toggle(g.groupId)}
              onRemove={() => onChange(groups.filter((x) => x.groupId !== g.groupId))}
              handle={<DragHandle {...sortable.handleProps(g.groupId)} />}
            />
            {isOpen && (
              <div className="border-b">
                {items.map((i) => {
                  const enabled = !g.excludedItemIds.includes(i.id)
                  return (
                    <div key={i.id} className="flex min-h-9 items-center gap-2.5 border-b pr-5 pl-14 text-sm last:border-b-0">
                      <Checkbox
                        checked={enabled}
                        aria-label={i.name}
                        onCheckedChange={(v) => patch(g.groupId, { excludedItemIds: v ? g.excludedItemIds.filter((x) => x !== i.id) : [...g.excludedItemIds, i.id] } as Partial<G>)}
                      />
                      {renderItem ? renderItem(i, g) : <span className={cn('min-w-0 flex-1 truncate', !enabled && 'text-muted-foreground')}>{i.name}</span>}
                    </div>
                  )
                })}
                {renderFooter?.(g)}
              </div>
            )}
          </div>
        )
      })}
      <span className="sr-only" aria-live="polite">
        {sortable.announce}
      </span>
    </div>
  )
}

/** Cnst-P-Material (and the «Матеріал» section of a part) */
export function MaterialSection({ ix, value, onChange }: { ix: SourceIndex; value: MaterialConfig; onChange: (v: MaterialConfig) => void }) {
  return (
    <>
      <Section title="Групи номенклатури" action={<GroupPicker ix={ix} taken={value.groups.map((g) => g.groupId)} accept={isMaterialGroup(ix)} onPick={(groupId) => onChange({ ...value, groups: [...value.groups, { groupId, excludedItemIds: [] }] })} />}>
        <GroupList
          ix={ix}
          groups={value.groups}
          onChange={(groups) => onChange({ ...value, groups })}
          renderItem={(i, g) => {
            const enabled = !g.excludedItemIds.includes(i.id)
            const stock = available(i)
            return (
              <>
                <button type="button" onClick={() => onChange({ ...value, defaultItemId: i.id })} className={cn('flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-none bg-transparent p-0 py-2 text-left', !enabled && 'text-muted-foreground')} title="Клік — матеріал за замовчуванням">
                  <span className="truncate">{i.name}</span>
                  {value.defaultItemId === i.id && <DefaultMark />}
                </button>
                <span className={cn('num flex-none text-[13px]', stock === 0 && 'text-muted-foreground')}>
                  {formatInt(stock)} {unitOf(ix, i)}
                </span>
              </>
            )
          }}
        />
      </Section>
      <Section title="У калькуляторі">
        <Pad>
          <SwitchRow label="Лише в наявності" checked={value.onlyInStock} onChange={(onlyInStock) => onChange({ ...value, onlyInStock })} />
          <SwitchRow label="Показувати залишок" checked={value.showStock} onChange={(showStock) => onChange({ ...value, showStock })} />
        </Pad>
      </Section>
    </>
  )
}

/** Cnst-P-Print / Cnst-P-Cut: options from the materials, one row per name */
export function OptionsSection({ ix, kind, materials, value, onChange, showRequired = true }: { ix: SourceIndex; kind: 'print' | 'cut'; materials: SourceItem[]; value: OptionsConfig; onChange: (v: OptionsConfig) => void; showRequired?: boolean }) {
  const rows = optionRows(ix, kind, materials, value)
  const sortable = useSortableList<string>({
    ids: rows.map((r) => r.key),
    label: (k) => k,
    onMove: (k, to) => onChange({ ...value, order: moveItem(rows.map((r) => r.key), (x) => x === k, to) }),
  })
  return (
    <>
      <Section title="Опції з матеріалів">
        {!rows.length && <p className="m-0 px-5 py-4 text-sm text-muted-foreground">{materials.length ? 'У вибраних матеріалів немає привʼязаного обладнання — налаштуйте «Оздоблення» в номенклатурі' : 'Спершу виберіть матеріали'}</p>}
        {rows.map((r) => (
          <div key={r.key} {...sortable.itemProps(r.key)} className={cn('flex min-h-11 items-center gap-2 border-b pr-5 pl-3 text-sm last:border-b-0', sortable.isDragging(r.key) && 'opacity-50', sortable.isOver(r.key) && 'shadow-[inset_0_2px_0_var(--primary)]')}>
            <DragHandle {...sortable.handleProps(r.key)} />
            <button type="button" onClick={() => onChange({ ...value, defaultOptionKey: r.key })} className={cn('flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-none bg-transparent p-0 py-2 text-left font-medium', !r.enabled && 'font-normal text-muted-foreground')} title="Клік — опція за замовчуванням">
              <span className="truncate">{r.name}</span>
              {value.defaultOptionKey === r.key && <DefaultMark />}
            </button>
            <span className="num text-[11px] text-muted-foreground">{`${r.count} з ${r.total}`}</span>
            {r.locked ? (
              <span className="grid h-5 w-9 place-items-center text-muted-foreground" title="Обовʼязкова опція машини — вимкнути не можна">
                <Lock className="size-4" aria-label="Обовʼязкова опція" />
              </span>
            ) : (
              <Switch checked={r.enabled} aria-label={r.name} onCheckedChange={(v) => onChange({ ...value, disabledOptionKeys: v ? value.disabledOptionKeys.filter((k) => k !== r.key) : [...value.disabledOptionKeys, r.key] })} />
            )}
          </div>
        ))}
        <span className="sr-only" aria-live="polite">
          {sortable.announce}
        </span>
      </Section>
      {showRequired && (
        <Section title="У калькуляторі">
          <Pad>
            <SwitchRow label="Обовʼязковий вибір" hint={value.required ? undefined : 'Менеджер може зняти вибір'} checked={value.required} onChange={(required) => onChange({ ...value, required })} />
          </Pad>
        </Section>
      )}
    </>
  )
}

/** Cnst-P-Coating: coating groups bound to the materials; sides come from the group */
export function CoatingSection({ ix, materials, value, onChange }: { ix: SourceIndex; materials: SourceItem[]; value: CoatingConfig; onChange: (v: CoatingConfig) => void }) {
  const rows = coatingRows(ix, materials, value)
  const ids = rows.flatMap((r) => r.items.map((i) => String(i.item.id)))
  const sortable = useSortableList<string>({
    ids,
    label: (id) => ix.items.get(Number(id))?.name ?? id,
    onMove: (id, to) => onChange({ ...value, order: moveItem(ids, (x) => x === id, to).map(Number) }),
  })
  const enabled = rows.flatMap((r) => r.items.filter((i) => i.enabled).map((i) => ({ ...i, group: r.group })))
  return (
    <>
      <Section title="Покриття з матеріалів">
        {!rows.length && <p className="m-0 px-5 py-4 text-sm text-muted-foreground">{materials.length ? 'До вибраних матеріалів не привʼязано груп покриттів' : 'Спершу виберіть матеріали'}</p>}
        {rows.map((r) => (
          <div key={r.group.id}>
            <div className="flex min-h-9 items-center gap-2 border-b bg-muted/60 px-5 text-sm font-medium">
              {r.group.name}
              <span className="num rounded-sm bg-background px-1.5 text-[11px] leading-[18px] font-normal text-muted-foreground">{r.group.sides === 1 ? '1+0' : '1+1'}</span>
            </div>
            {r.items.map(({ item, count, enabled: on }) => {
              const id = String(item.id)
              return (
                <div key={id} {...sortable.itemProps(id)} className={cn('flex min-h-11 items-center gap-2 border-b pr-5 pl-3 text-sm', sortable.isDragging(id) && 'opacity-50', sortable.isOver(id) && 'shadow-[inset_0_2px_0_var(--primary)]')}>
                  <DragHandle {...sortable.handleProps(id)} />
                  <span className={cn('min-w-0 flex-1 truncate', on ? 'font-medium' : 'text-muted-foreground')}>{item.name}</span>
                  <span className="num text-[11px] text-muted-foreground">{`${count} з ${materials.length}`}</span>
                  <Switch
                    checked={on}
                    aria-label={item.name}
                    onCheckedChange={(v) => onChange({ ...value, disabledItemIds: v ? value.disabledItemIds.filter((x) => x !== item.id) : [...value.disabledItemIds, item.id], defaultItemId: !v && value.defaultItemId === item.id ? null : value.defaultItemId })}
                  />
                </div>
              )
            })}
          </div>
        ))}
        <span className="sr-only" aria-live="polite">
          {sortable.announce}
        </span>
      </Section>
      <Section title="У калькуляторі">
        <Pad>
          <Field label="За замовчуванням">
            <Select value={value.defaultItemId === null ? NONE : String(value.defaultItemId)} onValueChange={(v) => onChange({ ...value, defaultItemId: v === NONE ? null : Number(v) })}>
              <SelectTrigger className="w-full" aria-label="Покриття за замовчуванням">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Без покриття</SelectItem>
                {enabled.map((i) => (
                  <SelectItem key={i.item.id} value={String(i.item.id)}>
                    {i.group.name} · {i.item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <SwitchRow
            label="Різні плівки на сторонах"
            hint="Лише дозвіл: для 1+1 у калькуляторі зʼявляться «Лице» і «Зворот» із замком між ними"
            checked={value.allowDifferentSides}
            onChange={(allowDifferentSides) => onChange({ ...value, allowDifferentSides })}
          />
        </Pad>
      </Section>
    </>
  )
}

const PER_LABEL: Record<Per, string> = { item: 'на виріб', sheet: 'на аркуш', order: 'на замовлення' }

/** Cnst-P-Post / Cnst-P-Post-Count / Cnst-P-Custom */
export function WorkPanel({ ix, groups, onChange, custom }: { ix: SourceIndex; groups: WorkGroup[]; onChange: (g: WorkGroup[]) => void; custom?: boolean }) {
  const patch = (id: string, p: Partial<WorkGroup>) => onChange(groups.map((g) => (g.groupId === id ? { ...g, ...p } : g)))
  return (
    <Section
      title="Групи номенклатури"
      action={
        <GroupPicker
          ix={ix}
          taken={groups.map((g) => g.groupId)}
          accept={isWorkGroup(ix)}
          onPick={(groupId) => onChange([...groups, { groupId, excludedItemIds: [], defaultItemId: null, per: 'item', askCount: false, maxCount: 10, defaultCount: 1, dataFile: false }])}
        />
      }
    >
      <GroupList
        ix={ix}
        groups={groups}
        onChange={onChange}
        single
        renderItem={(i, g) => {
          const enabled = !g.excludedItemIds.includes(i.id)
          return (
            <>
              <span className={cn('min-w-0 flex-1 truncate', !enabled && 'text-muted-foreground')}>{i.name}</span>
              <DefaultSlot on={g.defaultItemId === i.id} label={i.name} onClick={() => patch(g.groupId, { defaultItemId: g.defaultItemId === i.id ? null : i.id })} />
            </>
          )
        }}
        renderFooter={(g) => (
          <div className="flex flex-col gap-3 py-4 pr-5 pl-14">
            <Field label="Рахувати" className="max-w-[240px]">
              <Select value={g.per} onValueChange={(per) => patch(g.groupId, { per: per as Per })}>
                <SelectTrigger className="w-full" aria-label="Рахувати">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(PER_LABEL) as Per[]).map((p) => (
                    <SelectItem key={p} value={p}>
                      {PER_LABEL[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <SwitchRow label="Вказувати кількість" hint={g.askCount ? undefined : 'У коді count = 1'} checked={g.askCount} onChange={(askCount) => patch(g.groupId, { askCount })} />
            {g.askCount && (
              <div className="grid grid-cols-2 gap-3">
                <NumInput label="Макс" unit="шт" value={g.maxCount} min={1} onChange={(maxCount) => patch(g.groupId, { maxCount: Math.round(maxCount) })} invalid={g.defaultCount > g.maxCount} />
                <NumInput label="За замовчуванням" unit="шт" value={g.defaultCount} min={1} onChange={(defaultCount) => patch(g.groupId, { defaultCount: Math.round(defaultCount) })} invalid={g.defaultCount > g.maxCount} />
              </div>
            )}
            {custom && <SwitchRow label="Файл даних" hint="CSV / XLSX на кроці «Макети»; записів має бути стільки, скільки тираж" checked={g.dataFile} onChange={(dataFile) => patch(g.groupId, { dataFile })} />}
          </div>
        )}
      />
    </Section>
  )
}
