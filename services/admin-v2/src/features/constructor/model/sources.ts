/**
 * Where the options of a product come from — plain TS, used by the editor and by the mock backend.
 *
 * Materials, post-press, customisation, binding, fixing, shirts and cups are nomenclature groups.
 * Print, cut and coating are DERIVED: the finishing bindings of the selected materials (an item's own
 * finishing overrides its group's). Machines that fail the carrier or format of a material are skipped.
 * The same option name on several machines is ONE row (key = name); the nomenclature priority (binding
 * order, then mode order) chooses the machine for each material.
 */
import type { Finishing, Unit } from '@/features/nomenclature/types'

import type { CoatingConfig, GroupRef, OptionsConfig, SourceGroup, SourceItem, SourceMachine, SourceOption, Sources, VariantsParam } from '../types'

export interface SourceIndex {
  src: Sources
  groups: Map<string, SourceGroup>
  items: Map<number, SourceItem>
  machines: Map<string, SourceMachine>
  byGroup: Map<string, SourceItem[]>
}

export function indexSources(src: Sources): SourceIndex {
  const byGroup = new Map<string, SourceItem[]>()
  for (const i of src.items) byGroup.set(i.groupId, [...(byGroup.get(i.groupId) ?? []), i])
  return {
    src,
    groups: new Map(src.groups.map((g) => [g.id, g])),
    items: new Map(src.items.map((i) => [i.id, i])),
    machines: new Map(src.machines.map((m) => [m.id, m])),
    byGroup,
  }
}

export const UNIT_LABEL: Record<Unit, string> = { sheet: 'арк', m2: 'м²', mp: 'м', pcs: 'шт', op: 'оп' }

export const groupItems = (ix: SourceIndex, groupId: string) => ix.byGroup.get(groupId) ?? []
export const unitOf = (ix: SourceIndex, item: SourceItem) => UNIT_LABEL[ix.groups.get(item.groupId)?.unit ?? 'pcs']
/** stock minus the reserve of orders */
export const available = (item: SourceItem) => Math.max(0, item.stock - item.reserve)

/** works, services and piece goods — no format, no characteristics */
export const isWorkGroup = (ix: SourceIndex) => (id: string) => {
  const items = groupItems(ix, id)
  return items.length > 0 && !items.some((i) => i.sizes.length > 0 || i.rollWidths.length > 0) && !(ix.groups.get(id)?.attributes.length ?? 0)
}

/** items of the groups that are not excluded, in group order */
export function enabledItems(ix: SourceIndex, groups: GroupRef[]): SourceItem[] {
  return groups.flatMap((g) => groupItems(ix, g.groupId).filter((i) => !g.excludedItemIds.includes(i.id)))
}

export function finishingOf(ix: SourceIndex, item: SourceItem): Finishing {
  return item.finishing ?? ix.groups.get(item.groupId)?.finishing ?? { print: [], cut: [], coatings: [] }
}

/** goods (shirts, cups) have no format — machines are not filtered by it */
const hasFormat = (item: SourceItem) => item.rollWidths.length > 0 || item.sizes.some((s) => s.w > 0 && s.h > 0)

/** carrier and format limits of the machine */
export function machineFits(m: SourceMachine, item: SourceItem): boolean {
  if (!hasFormat(item)) return true
  if (m.carrier !== item.carrier) return false
  if (item.carrier === 'roll') return item.rollWidths.some((r) => (m.rollMinW == null || r.width >= m.rollMinW) && (m.rollMaxW == null || r.width <= m.rollMaxW))
  const inside = (w: number, h: number) => (m.minW == null || w >= m.minW) && (m.maxW == null || w <= m.maxW) && (m.minH == null || h >= m.minH) && (m.maxH == null || h <= m.maxH)
  return item.sizes.some((s) => s.w > 0 && (inside(s.w, s.h) || inside(s.h, s.w)))
}

export interface ResolvedOption {
  key: string
  name: string
  machine: SourceMachine
  option: SourceOption
  /** a required / non-toggleable option of the machine: cannot be switched off */
  locked: boolean
}

/** print or cut options of one material, in nomenclature priority: one per name, or one per name and machine (`perMachine`) */
export function optionsOf(ix: SourceIndex, kind: 'print' | 'cut', item: SourceItem, perMachine = false): ResolvedOption[] {
  const out: ResolvedOption[] = []
  const seen = new Set<string>()
  for (const b of finishingOf(ix, item)[kind]) {
    const m = ix.machines.get(b.equipmentId)
    if (!m || !machineFits(m, item)) continue
    const longSide = Math.max(...item.sizes.map((s) => Math.max(s.w, s.h)), 0)
    for (const modeId of b.modes) {
      const o = m.options.find((x) => x.id === modeId)
      const id = o && (perMachine ? `${m.id}/${o.name}` : o.name)
      if (!o || !id || seen.has(id)) continue
      if (item.carrier === 'sheet' && o.maxLengthMm != null && longSide > o.maxLengthMm) continue
      seen.add(id)
      out.push({ key: o.name, name: o.name, machine: m, option: o, locked: o.required || !o.toggleable })
    }
  }
  return out
}

/** stored order first, then new keys in their natural order */
export function ordered<K>(keys: K[], order: K[]): K[] {
  return [...order.filter((k) => keys.includes(k)), ...keys.filter((k) => !order.includes(k))]
}

export interface OptionRow {
  key: string
  name: string
  locked: boolean
  enabled: boolean
  /** materials the option is available for («9 з 9») */
  count: number
  total: number
}

export function optionRows(ix: SourceIndex, kind: 'print' | 'cut', materials: SourceItem[], cfg: OptionsConfig): OptionRow[] {
  const byKey = new Map<string, { name: string; locked: boolean; count: number }>()
  for (const m of materials)
    for (const o of optionsOf(ix, kind, m)) {
      const r = byKey.get(o.key) ?? { name: o.name, locked: false, count: 0 }
      r.count++
      r.locked ||= o.locked
      byKey.set(o.key, r)
    }
  return ordered([...byKey.keys()], cfg.order).map((key) => {
    const r = byKey.get(key)!
    return { key, name: r.name, locked: r.locked, enabled: r.locked || !cfg.disabledOptionKeys.includes(key), count: r.count, total: materials.length }
  })
}

/** what a manager can pick for a material, in the product order */
export function availableOptions(ix: SourceIndex, kind: 'print' | 'cut', item: SourceItem, cfg: OptionsConfig): ResolvedOption[] {
  const opts = optionsOf(ix, kind, item).filter((o) => o.locked || !cfg.disabledOptionKeys.includes(o.key))
  const keys = ordered(
    opts.map((o) => o.key),
    cfg.order,
  )
  return keys.map((k) => opts.find((o) => o.key === k)!)
}

/** the same options, but every machine that offers one is a separate row (the print menu of the calculator) */
export function machineOptions(ix: SourceIndex, kind: 'print' | 'cut', item: SourceItem, cfg: OptionsConfig): ResolvedOption[] {
  const all = optionsOf(ix, kind, item, true)
  return availableOptions(ix, kind, item, cfg).flatMap((o) => all.filter((x) => x.key === o.key))
}

/** the option picked by the manager; the machine — picked by hand or the first by priority */
export function pickOption(ix: SourceIndex, kind: 'print' | 'cut', item: SourceItem | undefined, cfg: OptionsConfig, key: string | null | undefined, machineId?: string | null): ResolvedOption | null {
  if (!item || !key) return null
  const list = machineOptions(ix, kind, item, cfg).filter((o) => o.key === key)
  return list.find((o) => o.machine.id === machineId) ?? list[0] ?? null
}

/** the default if it is available for the material, otherwise the first available */
export function defaultOption(ix: SourceIndex, kind: 'print' | 'cut', item: SourceItem | undefined, cfg: OptionsConfig): ResolvedOption | null {
  if (!item) return null
  const list = availableOptions(ix, kind, item, cfg)
  return list.find((o) => o.key === cfg.defaultOptionKey) ?? (cfg.required ? (list[0] ?? null) : null)
}

// ---------------------------------------------------------------- coatings

/** coating items bound to one material (variants of its coating bindings) */
export function coatingsOf(ix: SourceIndex, item: SourceItem): SourceItem[] {
  return finishingOf(ix, item).coatings.flatMap((c) => c.variants.map((id) => ix.items.get(id)).filter((x): x is SourceItem => Boolean(x)))
}

export interface CoatingRow {
  group: SourceGroup
  items: { item: SourceItem; count: number; enabled: boolean }[]
}

export function coatingRows(ix: SourceIndex, materials: SourceItem[], cfg: CoatingConfig): CoatingRow[] {
  const count = new Map<number, number>()
  for (const m of materials) for (const c of new Set(coatingsOf(ix, m))) count.set(c.id, (count.get(c.id) ?? 0) + 1)
  const ids = ordered([...count.keys()], cfg.order)
  const rows: CoatingRow[] = []
  for (const id of ids) {
    const item = ix.items.get(id)!
    const group = ix.groups.get(item.groupId)
    if (!group) continue
    let row = rows.find((r) => r.group.id === group.id)
    if (!row) rows.push((row = { group, items: [] }))
    row.items.push({ item, count: count.get(id)!, enabled: !cfg.disabledItemIds.includes(id) })
  }
  return rows
}

/** coatings a manager can pick for a material */
export function availableCoatings(ix: SourceIndex, item: SourceItem | undefined, cfg: CoatingConfig): SourceItem[] {
  if (!item) return []
  const list = coatingsOf(ix, item).filter((c) => !cfg.disabledItemIds.includes(c.id))
  return ordered(
    list.map((c) => c.id),
    cfg.order,
  ).map((id) => list.find((c) => c.id === id)!)
}

export const coatingSides = (ix: SourceIndex, item: SourceItem | undefined) => (item ? (ix.groups.get(item.groupId)?.sides ?? 2) : 2)

// ---------------------------------------------------------------- variants (shirts, cups)

/** all values of a characteristic in the groups, in the order they first appear */
export function attributeValues(ix: SourceIndex, groups: GroupRef[], key: string): string[] {
  const out: string[] = []
  for (const g of groups) for (const i of groupItems(ix, g.groupId)) if (i.attributes[key] && !out.includes(i.attributes[key])) out.push(i.attributes[key])
  return out
}

/** items enabled in the product: not excluded, no disabled value */
export function variantItems(ix: SourceIndex, p: VariantsParam): SourceItem[] {
  return enabledItems(ix, p.groups).filter((i) => p.attributes.every((a) => !a.disabledValues.includes(i.attributes[a.key])))
}

