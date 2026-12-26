import { ChevronDown, ChevronRight, Plus, X } from 'lucide-react'
import { useState } from 'react'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { DefaultMark, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { formatInt, plural } from '@/lib/format'
import { moveItem, useSortableList } from '@/lib/useSortableList'
import { cn } from '@/lib/utils'

import { PLACE_LABEL } from '../../model/params'
import { attributeValues, available, groupItems, isWorkGroup, type SourceIndex, unitOf } from '../../model/sources'
import type { FixingParam, GroupRef, Placement, PlacesParam, StretchParam, ToggleItem, VariantsParam } from '../../types'
import { CountOf, DefaultName, DragHandle, GroupPicker, ItemPicker, NumInput, Pad, Section, SwitchRow } from './chrome'
import { parseNum } from './num'

const PLACEMENT: { value: Placement; label: string }[] = [
  { value: 'choice', label: 'Вибір' },
  { value: 'rows', label: 'Рядки' },
  { value: 'columns', label: 'Стовпці' },
]

/** groups with characteristics (Футболки, Чашки) */
const isVariantGroup = (ix: SourceIndex) => (id: string) => (ix.groups.get(id)?.attributes.length ?? 0) > 0

/**
 * Cnst-P-Shirt / Cnst-P-Cup: values of the group characteristics are switched on and off; a filled chip is in the product.
 * Cups: groups by volume, each cup has its own checkbox; the group field gets a name when there are several groups.
 */
export function VariantsPanel({ ix, value, onChange }: { ix: SourceIndex; value: VariantsParam; onChange: (v: VariantsParam) => void }) {
  const cup = value.type === 'cup'
  const [open, setOpen] = useState<string | null>(cup && value.groups.length ? value.groups[0].groupId : null)
  const sortable = useSortableList<string>({
    ids: value.groups.map((g) => g.groupId),
    label: (id) => ix.groups.get(id)?.name ?? id,
    onMove: (id, to) => onChange({ ...value, groups: moveItem(value.groups, (g) => g.groupId === id, to) }),
  })
  const keys = [...new Set(value.groups.flatMap((g) => ix.groups.get(g.groupId)?.attributes ?? []))]
  const syncAttributes = (groups: GroupRef[]) => {
    const all = [...new Set(groups.flatMap((g) => ix.groups.get(g.groupId)?.attributes ?? []))]
    const attrs = all.map((key, i) => value.attributes.find((a) => a.key === key) ?? { key, placement: cup ? ('choice' as const) : i === 2 ? ('rows' as const) : i === 3 ? ('columns' as const) : ('choice' as const), disabledValues: [], default: null })
    onChange({ ...value, groups, attributes: attrs })
  }
  const setAttr = (key: string, p: Partial<VariantsParam['attributes'][number]>) => {
    // Рядки and Стовпці take one characteristic each: the previous one goes back to «Вибір»
    const attrs = value.attributes.map((a) => (a.key === key ? { ...a, ...p } : p.placement && p.placement !== 'choice' && a.placement === p.placement ? { ...a, placement: 'choice' as const } : a))
    onChange({ ...value, attributes: attrs })
  }
  return (
    <>
      <Section title="Групи номенклатури" action={<GroupPicker ix={ix} taken={value.groups.map((g) => g.groupId)} accept={isVariantGroup(ix)} onPick={(groupId) => syncAttributes([...value.groups, { groupId, excludedItemIds: [] }])} />}>
        {!value.groups.length && <p className="m-0 px-5 py-4 text-sm text-muted-foreground">Додайте групу з характеристиками</p>}
        {value.groups.map((g) => {
          const items = groupItems(ix, g.groupId)
          const on = items.filter((i) => !g.excludedItemIds.includes(i.id)).length
          const isOpen = open === g.groupId
          const name = ix.groups.get(g.groupId)?.name ?? 'Група видалена'
          return (
            <div key={g.groupId} {...sortable.itemProps(g.groupId)} className={cn(sortable.isDragging(g.groupId) && 'opacity-50')}>
              <div className="flex min-h-11 items-center gap-1.5 border-b pr-3 pl-3">
                <DragHandle {...sortable.handleProps(g.groupId)} />
                <button type="button" onClick={() => setOpen(isOpen ? null : g.groupId)} aria-expanded={isOpen} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-none bg-transparent p-0 py-2 text-left text-sm font-medium">
                  {isOpen ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
                  <span className="truncate">{name}</span>
                  {cup ? <CountOf on={on} total={items.length} /> : <span className="num rounded-sm bg-muted px-1.5 text-[11px] leading-[18px] text-muted-foreground">{`${items.length} ${plural(items.length, ['позиція', 'позиції', 'позицій'])}`}</span>}
                </button>
                <Button variant="ghost" size="icon-sm" aria-label={`Прибрати групу «${name}»`} onClick={() => syncAttributes(value.groups.filter((x) => x.groupId !== g.groupId))}>
                  <X />
                </Button>
              </div>
              {isOpen && (
                <div className="border-b">
                  {items.map((i) => {
                    const enabled = !g.excludedItemIds.includes(i.id)
                    return (
                      <label key={i.id} className="flex min-h-9 cursor-pointer items-center gap-2.5 border-b pr-5 pl-14 text-sm last:border-b-0">
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={enabled}
                          onChange={(e) => onChange({ ...value, groups: value.groups.map((x) => (x.groupId === g.groupId ? { ...x, excludedItemIds: e.target.checked ? x.excludedItemIds.filter((id) => id !== i.id) : [...x.excludedItemIds, i.id] } : x)) })}
                        />
                        {cup ? <DefaultName name={i.name} on={value.defaultItemId === i.id} enabled={enabled} className="font-normal" onClick={() => onChange({ ...value, defaultItemId: i.id })} /> : <span className={cn('min-w-0 flex-1 truncate', !enabled && 'text-muted-foreground')}>{i.name}</span>}
                        <span className={cn('num flex-none text-[13px]', available(i) === 0 && 'text-muted-foreground')}>
                          {formatInt(available(i))} {unitOf(ix, i)}
                        </span>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </Section>
      {cup && value.groups.length > 1 && (
        <Section title="Вибір групи в калькуляторі">
          <Pad>
            <Field label="Назва поля">
              <Input value={value.groupFieldName} onChange={(e) => onChange({ ...value, groupFieldName: e.target.value })} placeholder="Обʼєм" aria-label="Назва поля вибору групи" />
            </Field>
          </Pad>
        </Section>
      )}
      {!cup &&
        keys.map((key) => {
          const a = value.attributes.find((x) => x.key === key) ?? { key, placement: 'choice' as const, disabledValues: [], default: null }
          const values = attributeValues(ix, value.groups, key)
          return (
            <Section key={key} title={key} action={<Segmented ariaLabel={`Розміщення «${key}»`} value={a.placement} onChange={(placement) => setAttr(key, { placement })} options={PLACEMENT} />}>
              <Pad>
                <div className="flex flex-wrap gap-1.5">
                  {values.map((v) => {
                    const on = !a.disabledValues.includes(v)
                    return (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setAttr(key, { disabledValues: on ? [...a.disabledValues, v] : a.disabledValues.filter((x) => x !== v), default: on && a.default === v ? null : a.default })}
                        onDoubleClick={() => on && setAttr(key, { default: v })}
                        title="Клік — увімкнути / вимкнути, подвійний клік — за замовчуванням"
                        className={cn('inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-3 text-[13px] font-medium', on ? 'border-primary bg-primary text-primary-foreground' : 'bg-background text-foreground')}
                      >
                        {v}
                        {a.default === v && <DefaultMark className="text-current" />}
                      </button>
                    )
                  })}
                </div>
              </Pad>
            </Section>
          )
        })}
    </>
  )
}

/** Cnst-P-Places: four places with their largest print, ready formats, custom size */
export function PlacesPanel({ value, onChange, onZone }: { value: PlacesParam; onChange: (v: PlacesParam) => void; onZone: (key: PlacesParam['items'][number]['key']) => void }) {
  const sortable = useSortableList<string>({
    ids: value.items.map((i) => i.key),
    label: (k) => PLACE_LABEL[k as PlacesParam['items'][number]['key']],
    onMove: (k, to) => onChange({ ...value, items: moveItem(value.items, (i) => i.key === k, to) }),
  })
  const [name, setName] = useState('')
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const w = parseNum(a)
  const h = parseNum(b)
  const ok = w !== null && h !== null && w > 0 && h > 0
  const patch = (key: string, p: Partial<PlacesParam['items'][number]>) => onChange({ ...value, items: value.items.map((i) => (i.key === key ? { ...i, ...p } : i)) })
  return (
    <>
      <Section title="Положення">
        {value.items.map((i) => (
          <div key={i.key} {...sortable.itemProps(i.key)} className={cn('flex flex-col gap-3 border-b py-3 pr-5 pl-3 last:border-b-0', sortable.isDragging(i.key) && 'opacity-50')}>
            <div className="flex items-center gap-2 text-sm">
              <DragHandle {...sortable.handleProps(i.key)} />
              <button
                type="button"
                className={cn('flex cursor-pointer items-center gap-2 border-none bg-transparent p-0 font-medium', !i.enabled && 'font-normal text-muted-foreground')}
                title="Клік — вибране за замовчуванням"
                onClick={() => onChange({ ...value, defaultKeys: value.defaultKeys.includes(i.key) ? value.defaultKeys.filter((k) => k !== i.key) : [...value.defaultKeys, i.key] })}
              >
                {PLACE_LABEL[i.key]}
                {value.defaultKeys.includes(i.key) && <DefaultMark />}
              </button>
              <button type="button" className="ml-auto cursor-pointer border-none bg-transparent px-1 py-0 text-[13px] font-medium text-primary" onClick={() => onZone(i.key)}>
                Зона на фото
              </button>
              <Switch checked={i.enabled} aria-label={PLACE_LABEL[i.key]} onCheckedChange={(enabled) => patch(i.key, { enabled })} />
            </div>
            {i.enabled && (
              <div className="grid grid-cols-2 gap-3 pl-7">
                <NumInput label="Макс. ширина" unit="мм" value={i.maxWidth} onChange={(maxWidth) => patch(i.key, { maxWidth })} />
                <NumInput label="Макс. висота" unit="мм" value={i.maxHeight} onChange={(maxHeight) => patch(i.key, { maxHeight })} />
              </div>
            )}
          </div>
        ))}
      </Section>
      <Section title="Готові формати">
        <Pad>
          <div className="flex flex-wrap gap-1.5">
            {value.presets.map((p, k) => (
              <span key={k} className="inline-flex h-6 items-center gap-1 rounded-md bg-muted pr-1 pl-2 text-xs">
                <button type="button" onClick={() => onChange({ ...value, defaultPreset: k })} className="inline-flex cursor-pointer items-center gap-1 border-none bg-transparent p-0">
                  {p.name ? `${p.name} · ` : ''}
                  {p.width} × {p.height}
                  {value.defaultPreset === k && <DefaultMark />}
                </button>
                <button
                  type="button"
                  aria-label={`Прибрати ${p.name}`}
                  onClick={() => onChange({ ...value, presets: value.presets.filter((_, x) => x !== k), defaultPreset: value.defaultPreset === k ? null : value.defaultPreset !== null && value.defaultPreset > k ? value.defaultPreset - 1 : value.defaultPreset })}
                  className="grid size-4 cursor-pointer place-items-center rounded-sm border-none bg-transparent p-0 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Назва" aria-label="Назва формату" />
            <Input value={a} onChange={(e) => setA(e.target.value)} placeholder="Ширина, мм" aria-label="Ширина" inputMode="decimal" />
            <Input value={b} onChange={(e) => setB(e.target.value)} placeholder="Висота, мм" aria-label="Висота" inputMode="decimal" />
            <Button
              variant="outline"
              disabled={!ok}
              onClick={() => {
                onChange({ ...value, presets: [...value.presets, { name: name.trim(), width: w!, height: h! }] })
                setName('')
                setA('')
                setB('')
              }}
            >
              <Plus />
              Додати
            </Button>
          </div>
        </Pad>
      </Section>
      <Section title="У калькуляторі">
        <Pad>
          <SwitchRow label="Довільний розмір" checked={value.allowCustom} onChange={(allowCustom) => onChange({ ...value, allowCustom })} />
        </Pad>
      </Section>
    </>
  )
}

/** single items of the nomenclature as switches; ⋮⋮ order = calculator order (frames, fixings) */
function ToggleItems({ ix, items, onChange, defaultId, onDefault }: { ix: SourceIndex; items: ToggleItem[]; onChange: (i: ToggleItem[]) => void; defaultId?: number | null; onDefault?: (id: number) => void }) {
  const nameOf = (id: number) => ix.items.get(id)?.name ?? `Позиція #${id} (видалена)`
  const sortable = useSortableList<string>({
    ids: items.map((i) => String(i.itemId)),
    label: (id) => nameOf(Number(id)),
    onMove: (id, to) => onChange(moveItem(items, (i) => String(i.itemId) === id, to)),
  })
  if (!items.length) return <p className="m-0 px-5 py-4 text-sm text-muted-foreground">Додайте позицію номенклатури</p>
  return (
    <div>
      {items.map((t) => {
        const id = String(t.itemId)
        const name = nameOf(t.itemId)
        const item = ix.items.get(t.itemId)
        return (
          <div key={id} {...sortable.itemProps(id)} className={cn('flex min-h-11 items-center gap-2 border-b pr-5 pl-3 text-sm last:border-b-0', sortable.isDragging(id) && 'opacity-50', sortable.isOver(id) && 'shadow-[inset_0_2px_0_var(--primary)]')}>
            <DragHandle {...sortable.handleProps(id)} />
            {onDefault ? <DefaultName name={name} on={defaultId === t.itemId} enabled={t.enabled} onClick={() => onDefault(t.itemId)} /> : <span className={cn('min-w-0 flex-1 truncate', t.enabled ? 'font-medium' : 'text-muted-foreground')}>{name}</span>}
            {item && <span className="text-xs text-muted-foreground">{unitOf(ix, item)}</span>}
            <Switch checked={t.enabled} aria-label={name} onCheckedChange={(enabled) => onChange(items.map((x) => (x.itemId === t.itemId ? { ...x, enabled } : x)))} />
          </div>
        )
      })}
      <span className="sr-only" aria-live="polite">
        {sortable.announce}
      </span>
    </div>
  )
}

/** the default must stay switched on */
const keepDefault = (items: ToggleItem[], id: number | null, fallback: number | null) => (items.some((i) => i.enabled && i.itemId === id) ? id : fallback)

/** Cnst-P-Stretch: wrap, frame profiles, with / without stretching by default */
export function StretchPanel({ ix, value, onChange }: { ix: SourceIndex; value: StretchParam; onChange: (v: StretchParam) => void }) {
  const setFrames = (frames: ToggleItem[]) => onChange({ ...value, frames, defaultFrameId: keepDefault(frames, value.defaultFrameId, frames.find((f) => f.enabled)?.itemId ?? null) })
  return (
    <>
      <Section title="Підворот">
        <Pad>
          <NumInput label="З кожного боку" unit="мм" value={value.wrapMm} min={0} onChange={(wrapMm) => onChange({ ...value, wrapMm })} className="max-w-[240px]" />
        </Pad>
      </Section>
      <Section title="Підрамник" action={<ItemPicker ix={ix} taken={value.frames.map((i) => i.itemId)} accept={isWorkGroup(ix)} onPick={(itemId) => setFrames([...value.frames, { itemId, enabled: true }])} />}>
        <ToggleItems ix={ix} items={value.frames} onChange={setFrames} defaultId={value.defaultFrameId} onDefault={(id) => onChange({ ...value, defaultFrameId: id })} />
      </Section>
      <Section title="У калькуляторі">
        <Pad>
          <SwitchRow label="З натяжкою за замовчуванням" checked={value.default} onChange={(d) => onChange({ ...value, default: d })} />
        </Pad>
      </Section>
    </>
  )
}

const NONE = '__none'

/** Cnst-P-Fixing: one variant per piece, only with stretching */
export function FixingPanel({ ix, value, onChange }: { ix: SourceIndex; value: FixingParam; onChange: (v: FixingParam) => void }) {
  const setItems = (items: ToggleItem[]) => onChange({ ...value, items, defaultItemId: keepDefault(items, value.defaultItemId, null) })
  return (
    <>
      <Section title="Позиції номенклатури" action={<ItemPicker ix={ix} taken={value.items.map((i) => i.itemId)} accept={isWorkGroup(ix)} onPick={(itemId) => setItems([...value.items, { itemId, enabled: true }])} />}>
        <ToggleItems ix={ix} items={value.items} onChange={setItems} />
      </Section>
      <Section title="У калькуляторі">
        <Pad>
          <Field label="За замовчуванням">
            <Select value={value.defaultItemId === null ? NONE : String(value.defaultItemId)} onValueChange={(v) => onChange({ ...value, defaultItemId: v === NONE ? null : Number(v) })}>
              <SelectTrigger className="w-full" aria-label="Кріплення за замовчуванням">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Без кріплення</SelectItem>
                {value.items
                  .filter((i) => i.enabled)
                  .map((i) => (
                    <SelectItem key={i.itemId} value={String(i.itemId)}>
                      {ix.items.get(i.itemId)?.name ?? `Позиція #${i.itemId} (видалена)`}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </Field>
        </Pad>
      </Section>
    </>
  )
}
