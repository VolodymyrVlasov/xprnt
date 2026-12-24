/**
 * One row of the «Параметри» list (Cnst-Params*): subtitle + chips of what is SELECTED.
 * Disabled values are not shown; a grey ✓ marks the default.
 */
import { formatInt, plural } from '@/lib/format'

import { derivationItems, getParam, PART_KEYS, paramLabel } from '../model/params'
import { attributeValues, coatingRows, enabledItems, groupItems, optionRows, type SourceIndex, variantItems } from '../model/sources'
import type { GroupRef, MaterialConfig, OptionsConfig, Param, PartKey, PlaceKey, Product, QuantityParam, SetsParam, SizeKey, WorkGroup } from '../types'

export interface Chip {
  label: string
  dflt?: boolean
  /** plain grey text between chips (ranges, captions) */
  text?: boolean
}

export interface ParamSummary {
  title: string
  subtitle: string
  chips: Chip[]
}

export const PLACE_LABEL: Record<PlaceKey, string> = { front: 'Перед', back: 'Спина', sleeveLeft: 'Рукав лівий', sleeveRight: 'Рукав правий' }
const SIZE_WORD: Record<SizeKey, string> = { width: 'ширина', height: 'висота', diameter: 'діаметр', radius: 'радіус' }

const n = (x: number) => formatInt(x)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function presetLabel(p: { name: string; width: number; height: number; diameter: number }) {
  const dims = p.diameter > 0 ? `Ø ${n(p.diameter)}` : `${n(p.width)} × ${n(p.height)}`
  return p.name && p.name !== dims ? `${p.name} · ${dims}` : dims
}

/** «Папір крейдований · 5 з 6» */
export function groupChips(ix: SourceIndex, groups: GroupRef[]): Chip[] {
  return groups.map((g) => {
    const all = groupItems(ix, g.groupId)
    const on = all.filter((i) => !g.excludedItemIds.includes(i.id)).length
    return { label: `${ix.groups.get(g.groupId)?.name ?? 'Група видалена'} · ${on} з ${all.length}` }
  })
}

function optionChips(ix: SourceIndex, kind: 'print' | 'cut', p: Pick<Product, 'params'>, cfg: OptionsConfig, part?: PartKey): Chip[] {
  return optionRows(ix, kind, derivationItems(p, ix, part), cfg)
    .filter((r) => r.enabled)
    .map((r) => ({ label: r.name, dflt: r.key === cfg.defaultOptionKey }))
}

function coatingChips(ix: SourceIndex, p: Pick<Product, 'params'>, part?: PartKey): Chip[] {
  const cfg = part ? getParam(p, part)?.coating : getParam(p, 'coating')
  if (!cfg) return []
  return coatingRows(ix, derivationItems(p, ix, part), cfg)
    .map((r) => {
      const on = r.items.filter((i) => i.enabled).length
      return on ? { label: `${r.group.name} ${r.group.sides === 1 ? '1+0' : '1+1'} · ${on} з ${r.items.length}` } : null
    })
    .filter((c): c is Chip => c !== null)
}

function materialSubtitle(ix: SourceIndex, m: MaterialConfig) {
  const items = enabledItems(ix, m.groups).length
  return `${m.groups.length} ${plural(m.groups.length, ['група', 'групи', 'груп'])} · ${items} ${plural(items, ['позиція', 'позиції', 'позицій'])}`
}

function workChips(ix: SourceIndex, groups: WorkGroup[]): Chip[] {
  return groupChips(ix, groups)
}

function qtyChips(q: QuantityParam | SetsParam, unit = ''): Chip[] {
  const out: Chip[] = [{ label: `${n(q.default)}${unit}`, dflt: true }]
  const range = `${n(q.min)}–${n(q.max)} · крок ${n(q.step)}`
  if (q.multiRun.enabled && q.multiRun.presets.length) {
    out.push({ label: `${range} · для КП:`, text: true })
    for (const p of q.multiRun.presets) out.push({ label: n(p) })
  } else out.push({ label: range, text: true })
  return out
}

export function paramSummary(prm: Param, product: Pick<Product, 'params' | 'templateKey'>, ix: SourceIndex): ParamSummary {
  const title = paramLabel(prm.type, product.templateKey)
  switch (prm.type) {
    case 'size': {
      const on = (Object.keys(prm.fields) as SizeKey[]).filter((k) => prm.fields[k].enabled)
      const main = prm.fields.diameter.enabled ? prm.fields.diameter : prm.fields.width
      const chips: Chip[] = prm.presets.map((p, i) => ({ label: presetLabel(p), dflt: i === prm.defaultPreset }))
      chips.push({ label: `${n(main.min)}–${n(Math.max(main.max, prm.fields.height.enabled ? prm.fields.height.max : 0))} мм`, text: true })
      const booklet = product.params.some((p) => p.type === 'block')
      return { title, subtitle: booklet ? 'Один на всі частини' : cap(on.map((k) => SIZE_WORD[k]).join(', ')) || 'Без полів', chips }
    }
    case 'material':
      return { title, subtitle: materialSubtitle(ix, prm), chips: groupChips(ix, prm.groups) }
    case 'print':
    case 'cut':
      return { title, subtitle: product.params.some((p) => p.type === 'shirt') ? 'З футболки' : 'З матеріалу', chips: optionChips(ix, prm.type, product, prm) }
    case 'coating':
      return { title, subtitle: 'З матеріалу', chips: coatingChips(ix, product) }
    case 'post':
    case 'custom':
      return { title, subtitle: 'Кілька на виріб', chips: workChips(ix, prm.groups) }
    case 'quantity': {
      if (product.params.some((p) => p.type === 'shirt')) {
        const shirt = getParam(product, 'shirt')!
        const rows = shirt.attributes.find((a) => a.placement === 'rows')?.key.toLowerCase()
        const cols = shirt.attributes.find((a) => a.placement === 'columns')?.key.toLowerCase()
        return { title, subtitle: rows && cols ? `Таблиця: ${rows} × ${cols}` : 'Таблиця', chips: [{ label: `${n(prm.min)}–${n(prm.max)} на ${cols ?? 'позицію'}`, text: true }] }
      }
      const sets = product.params.some((p) => p.type === 'sets')
      return { title, subtitle: sets ? 'Тираж одного макета' : 'Штук', chips: qtyChips(prm) }
    }
    case 'sets':
      return product.templateKey === 'booklet' ? { title, subtitle: 'Примірників', chips: qtyChips(prm) } : { title, subtitle: 'Різних макетів', chips: [{ label: n(prm.default), dflt: true }] }
    case 'cover':
    case 'block':
    case 'insert': {
      const pages = prm.pages.min === prm.pages.max ? `${n(prm.pages.min)} ${plural(prm.pages.min, ['сторінка', 'сторінки', 'сторінок'])}` : `${n(prm.pages.min)}–${n(prm.pages.max)} сторінок`
      const chips: Chip[] = [{ label: 'Матеріал', text: true }, ...groupChips(ix, prm.material.groups), { label: 'Друк', text: true }, ...optionChips(ix, 'print', product, prm.print, prm.type)]
      const coat = coatingChips(ix, product, prm.type)
      if (prm.coating && coat.length) chips.push({ label: 'Покриття', text: true }, ...coat)
      return { title, subtitle: prm.optional ? 'Необовʼязкова' : pages, chips }
    }
    case 'binding':
      return { title, subtitle: 'Один варіант', chips: prm.items.filter((i) => i.enabled).map((i) => ({ label: ix.items.get(i.itemId)?.name ?? `#${i.itemId}`, dflt: i.itemId === prm.defaultItemId })) }
    case 'shirt':
    case 'cup': {
      const chips: Chip[] = []
      if (prm.type === 'cup' && prm.groups.length > 1) chips.push({ label: prm.groupFieldName || 'Група', text: true }, ...groupChips(ix, prm.groups))
      const items = variantItems(ix, prm)
      for (const a of prm.attributes) {
        const values = attributeValues(ix, prm.groups, a.key).filter((v) => !a.disabledValues.includes(v) && items.some((i) => i.attributes[a.key] === v))
        chips.push({ label: a.key, text: true }, ...values.map((v) => ({ label: v, dflt: v === a.default })))
      }
      const g = prm.groups.length
      const subtitle =
        prm.type === 'cup'
          ? `${g} ${plural(g, ['група', 'групи', 'груп'])} · ${prm.attributes.map((a) => a.key.toLowerCase()).join(', ') || 'без характеристик'}`
          : `${g} ${plural(g, ['група', 'групи', 'груп'])} · ${prm.attributes.length} ${plural(prm.attributes.length, ['характеристика', 'характеристики', 'характеристик'])}`
      return { title, subtitle, chips }
    }
    case 'places':
      return { title, subtitle: 'Кілька на виріб', chips: prm.items.filter((i) => i.enabled).map((i) => ({ label: PLACE_LABEL[i.key], dflt: prm.defaultKeys.includes(i.key) })) }
    case 'stretch':
      return {
        title,
        subtitle: 'З натяжкою або без',
        chips: [
          { label: 'З натяжкою', dflt: prm.default },
          { label: 'Без натяжки', dflt: !prm.default },
          { label: `підворот ${n(prm.wrapMm)} мм`, text: true },
        ],
      }
    case 'fixing':
      return {
        title,
        subtitle: 'Лише з натяжкою',
        chips: [{ label: 'Без кріплення', dflt: prm.defaultItemId === null }, ...prm.items.filter((i) => i.enabled).map((i) => ({ label: ix.items.get(i.itemId)?.name ?? `#${i.itemId}`, dflt: i.itemId === prm.defaultItemId }))],
      }
  }
}

/** param types a product may get from «+ Додати параметр» — each type at most once */
export const ADDABLE_ORDER: Param['type'][] = ['size', 'material', 'print', 'cut', 'coating', 'post', 'custom', 'quantity', 'sets', ...PART_KEYS, 'binding', 'shirt', 'places', 'stretch', 'fixing', 'cup']
