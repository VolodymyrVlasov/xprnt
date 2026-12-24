import { ChevronDown, ChevronRight, Plus, X } from 'lucide-react'
import { useState } from 'react'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { DefaultMark, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { plural } from '@/lib/format'
import { moveItem, useSortableList } from '@/lib/useSortableList'
import { cn } from '@/lib/utils'

import { attributeValues, enabledItems, groupItems, type SourceIndex } from '../../model/sources'
import type { FixingParam, GroupRef, Placement, PlacesParam, StretchParam, ToggleItem, VariantsParam } from '../../types'
import { PLACE_LABEL } from '../summary'
import { CountOf, DefaultSlot, DragHandle, GroupPicker, NumInput, Pad, Section, SwitchRow } from './chrome'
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
                        <span className={cn('min-w-0 flex-1 truncate', !enabled && 'text-muted-foreground')}>{i.name}</span>
                        {cup && <DefaultSlot on={value.defaultItemId === i.id} label={i.name} onClick={() => onChange({ ...value, defaultItemId: i.id })} />}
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
        <Section title="Поле вибору групи">
          <Pad>
            <Field label="Назва поля">
              <Input value={value.groupFieldName} onChange={(e) => onChange({ ...value, groupFieldName: e.target.value })} placeholder="Обʼєм" aria-label="Назва поля вибору групи" />
            </Field>
            <span className="text-xs text-muted-foreground">Варіанти — назви груп; далі менеджер вибирає чашку цієї групи</span>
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
      {!cup && <p className="m-0 px-5 py-3 text-xs text-muted-foreground">Калькулятор показує лише комбінації, для яких є позиція. Поріг ціни — за сумою таблиці.</p>}
    </>
  )
}

/** Cnst-P-Places: four places with their largest print, ready formats, custom size */
export function PlacesPanel({ value, onChange }: { value: PlacesParam; onChange: (v: PlacesParam) => void }) {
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
              <Switch className="ml-auto" checked={i.enabled} aria-label={PLACE_LABEL[i.key]} onCheckedChange={(enabled) => patch(i.key, { enabled })} />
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
          <span className="text-xs text-muted-foreground">У калькуляторі показуються лише формати, що вміщуються в положення</span>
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

/** items of one nomenclature group as switches with a ✓ default (frames, fixings) */
function ToggleItems({ ix, items, defaultId, onChange, onDefault, allowNone }: { ix: SourceIndex; items: ToggleItem[]; defaultId: number | null; onChange: (i: ToggleItem[]) => void; onDefault: (id: number | null) => void; allowNone?: boolean }) {
  return (
    <div>
      {allowNone && (
        <div className="flex min-h-11 items-center gap-2 border-b px-5 text-sm">
          <span className="flex-1 text-muted-foreground">Без кріплення</span>
          <DefaultSlot on={defaultId === null} label="Без кріплення" onClick={() => onDefault(null)} />
          <span className="w-9" />
        </div>
      )}
      {items.map((t) => {
        const name = ix.items.get(t.itemId)?.name ?? `Позиція #${t.itemId} (видалена)`
        return (
          <div key={t.itemId} className="flex min-h-11 items-center gap-2 border-b px-5 text-sm last:border-b-0">
            <span className={cn('min-w-0 flex-1 truncate', t.enabled ? 'font-medium' : 'text-muted-foreground')}>{name}</span>
            <DefaultSlot on={defaultId === t.itemId} label={name} onClick={() => t.enabled && onDefault(t.itemId)} />
            <Switch
              checked={t.enabled}
              aria-label={name}
              onCheckedChange={(enabled) => {
                onChange(items.map((x) => (x.itemId === t.itemId ? { ...x, enabled } : x)))
                if (!enabled && defaultId === t.itemId) onDefault(allowNone ? null : (items.find((x) => x.enabled && x.itemId !== t.itemId)?.itemId ?? null))
              }}
            />
          </div>
        )
      })}
    </div>
  )
}

/** add the items of a group that are not in the list yet */
function addGroup(ix: SourceIndex, items: ToggleItem[], groupId: string): ToggleItem[] {
  const have = new Set(items.map((i) => i.itemId))
  return [...items, ...enabledItems(ix, [{ groupId, excludedItemIds: [] }]).filter((i) => !have.has(i.id)).map((i) => ({ itemId: i.id, enabled: true }))]
}

const groupsOf = (ix: SourceIndex, items: ToggleItem[]) => [...new Set(items.map((i) => ix.items.get(i.itemId)?.groupId).filter((g): g is string => Boolean(g)))]
const isGoodsGroup = (ix: SourceIndex) => (id: string) => groupItems(ix, id).length > 0 && !groupItems(ix, id).some((i) => i.sizes.length || i.rollWidths.length) && !(ix.groups.get(id)?.attributes.length ?? 0)

/** Cnst-P-Stretch: with / without stretching, wrap, frame profiles */
export function StretchPanel({ ix, value, onChange }: { ix: SourceIndex; value: StretchParam; onChange: (v: StretchParam) => void }) {
  return (
    <>
      <Section title="Натяжка">
        <Pad>
          <SwitchRow label="З натяжкою за замовчуванням" checked={value.default} onChange={(d) => onChange({ ...value, default: d })} />
          <NumInput label="Підворот · wrap" unit="мм" value={value.wrapMm} min={0} onChange={(wrapMm) => onChange({ ...value, wrapMm })} className="max-w-[240px]" />
          <span className="text-xs text-muted-foreground">З натяжкою розмір друку більший на підворот з кожного боку; підрамник — периметр у метрах × ціна з номенклатури.</span>
        </Pad>
      </Section>
      <Section title="Підрамник" action={<GroupPicker ix={ix} taken={groupsOf(ix, value.frames)} accept={isGoodsGroup(ix)} onPick={(g) => onChange({ ...value, frames: addGroup(ix, value.frames, g) })} />}>
        <ToggleItems ix={ix} items={value.frames} defaultId={value.defaultFrameId} onChange={(frames) => onChange({ ...value, frames })} onDefault={(id) => onChange({ ...value, defaultFrameId: id })} />
        {value.frames.filter((f) => f.enabled).length === 1 && <p className="m-0 px-5 py-3 text-xs text-muted-foreground">Одна позиція — ставиться сама, менеджер не вибирає</p>}
      </Section>
    </>
  )
}

/** Cnst-P-Fixing: one variant per piece, only with stretching */
export function FixingPanel({ ix, value, onChange }: { ix: SourceIndex; value: FixingParam; onChange: (v: FixingParam) => void }) {
  return (
    <Section title="Кріплення" action={<GroupPicker ix={ix} taken={groupsOf(ix, value.items)} accept={isGoodsGroup(ix)} onPick={(g) => onChange({ ...value, items: addGroup(ix, value.items, g) })} />}>
      <ToggleItems ix={ix} items={value.items} defaultId={value.defaultItemId} allowNone onChange={(items) => onChange({ ...value, items })} onDefault={(id) => onChange({ ...value, defaultItemId: id })} />
      <p className="m-0 px-5 py-3 text-xs text-muted-foreground">Показується лише з натяжкою; без натяжки значення скидається.</p>
    </Section>
  )
}
