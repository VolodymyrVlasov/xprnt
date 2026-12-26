/** «Тех. вимоги»: labels of the requirements and the options a rule can be bound to. */
import { configsOf, derivationItems, getParam, PART_KEYS } from '../model/params'
import { coatingRows, groupItems, optionRows, type SourceIndex } from '../model/sources'
import type { ColorModel, FileFormat, Fonts, Orientation, Product, Requirement, TechRule } from '../types'

export const REQUIREMENTS: Requirement[] = ['safe', 'tolerance', 'dpi', 'tac', 'fonts', 'orientation', 'colorModel', 'formats', 'cutLayer', 'whiteLayer', 'itemGap']

export const REQUIREMENT_LABEL: Record<Requirement, string> = {
  itemGap: 'Відстань між стікерами',
  safe: 'Безпечна зона',
  tolerance: 'Допуск розміру',
  dpi: 'Мін. роздільність',
  tac: 'Сумарне покриття (TAC)',
  fonts: 'Шрифти',
  orientation: 'Орієнтація',
  colorModel: 'Колірна модель',
  formats: 'Формати',
  cutLayer: 'Шар контуру порізки',
  whiteLayer: 'Шар білил',
}

/** numeric requirements carry a unit */
export const REQUIREMENT_UNIT: Partial<Record<Requirement, string>> = { itemGap: 'мм', safe: 'мм', tolerance: 'мм', dpi: 'dpi', tac: '%' }

export const FONTS_LABEL: Record<Fonts, string> = { outlinedOrEmbedded: 'Криві або вбудовані', outlined: 'Криві', embedded: 'Вбудовані' }
export const ORIENTATION_LABEL: Record<Orientation, string> = { any: 'Будь-яка', portrait: 'Книжкова', landscape: 'Альбомна' }
export const COLOR_LABEL: Record<ColorModel, string> = { cmyk: 'CMYK', rgbToCmyk: 'RGB → CMYK', spot: 'Spot' }
export const FORMAT_LABEL: Record<FileFormat, string> = { pdf: 'PDF', tiff: 'TIFF', jpg: 'JPG', png: 'PNG' }

/** values of the requirements picked from a list (rule value = the key) */
export const REQUIREMENT_VALUES: Partial<Record<Requirement, Record<string, string>>> = {
  fonts: FONTS_LABEL,
  orientation: ORIENTATION_LABEL,
  colorModel: COLOR_LABEL,
  formats: FORMAT_LABEL,
}

export const LEVEL_LABEL: Record<TechRule['level'], string> = { error: 'Обовʼязково', warning: 'Попередження' }

export interface RuleOption {
  key: string
  label: string
  enabled: boolean
}

/** options of print, cut, coatings, post-processing and customisation of the product */
export function ruleOptions(p: Pick<Product, 'params'>, ix: SourceIndex): RuleOption[] {
  const out = new Map<string, RuleOption>()
  const add = (key: string, label: string, enabled: boolean) => {
    const was = out.get(key)
    out.set(key, { key, label, enabled: enabled || Boolean(was?.enabled) })
  }
  const parts = PART_KEYS.filter((k) => getParam(p, k))
  for (const part of parts.length ? parts : [undefined]) {
    const materials = derivationItems(p, ix, part)
    const cfg = configsOf(p, part)
    if (cfg.print) for (const r of optionRows(ix, 'print', materials, cfg.print)) add(`print:${r.key}`, r.name, r.enabled)
    if (cfg.cut) for (const r of optionRows(ix, 'cut', materials, cfg.cut)) add(`cut:${r.key}`, r.name, r.enabled)
    if (cfg.coating) for (const row of coatingRows(ix, materials, cfg.coating)) for (const c of row.items) add(`coating:${c.item.id}`, c.item.name, c.enabled)
  }
  for (const kind of ['post', 'custom'] as const) {
    const prm = getParam(p, kind)
    for (const g of prm?.groups ?? []) for (const i of groupItems(ix, g.groupId)) add(`${kind}:${i.id}`, i.name, !g.excludedItemIds.includes(i.id))
  }
  return [...out.values()]
}

/** the option name of a key the product no longer offers: the part after «kind:» */
export const optionKeyName = (key: string) => key.split(':').slice(1).join(':')

/** «Шар контуру порізки: CutContour», «Сумарне покриття (TAC): 260 %» */
export function ruleText(r: TechRule): string {
  const unit = REQUIREMENT_UNIT[r.requirement]
  const listed = REQUIREMENT_VALUES[r.requirement]
  const value = listed ? r.value.split(',').filter(Boolean).map((v) => listed[v] ?? v).join(', ') : unit ? `${r.value} ${unit}` : r.value
  return `${REQUIREMENT_LABEL[r.requirement]}: ${value}`
}
