/**
 * Mock validation for «Калькулятор» switch (logic/12, 3/3). Errors block, warnings (yellow) don't.
 */
import { CUT_NONE, defaultConfig, materialOptions, paramOf, PARAM_LABEL, techsInMaterials } from '@/lib/catalog'
import type { CatalogProduct, Nomenclature, ValidationIssue, ValidationResult } from '@/types/catalog'

import { TEMPLATES } from '../data/catalog'
import { calculate } from './pricing'

export function validateProduct(p: CatalogProduct, nom: Nomenclature): ValidationResult {
  const errors: ValidationIssue[] = []
  const warnings: ValidationIssue[] = []
  const tpl = TEMPLATES.find((t) => t.id === p.templateId)!
  const idOf = (type: Parameters<typeof paramOf>[1]) => paramOf(p, type)?.id ?? null
  const err = (type: Parameters<typeof paramOf>[1] | null, text: string, tab: ValidationIssue['tab'] = 'params') => errors.push({ paramId: type ? idOf(type) : null, tab, text })

  for (const r of tpl.required) if (!paramOf(p, r)) err(null, `Немає обовʼязкового для шаблону параметра «${PARAM_LABEL[r]}»`)

  const size = paramOf(p, 'size')
  if (size) {
    if (size.min === null || size.max === null) err('size', 'Розмір: не задано межі (мін / макс)')
    else if (size.min >= size.max) err('size', 'Розмір: мінімум має бути менший за максимум')
    if (!size.frequent.length) warnings.push({ paramId: size.id, tab: 'params', text: 'Розмір: немає частих розмірів — під полем вводу не буде підказок' })
  }

  const mp = paramOf(p, 'material')
  const mats = materialOptions(p, nom)
  if (mp) {
    if (!mp.groups.length) err('material', 'Матеріал: не вибрано жодної групи номенклатури')
    else if (!mats.some((m) => m.visible)) err('material', 'Матеріал: жодна позиція не дає значення в наявності')
    const noDefault = mats.filter((m) => m.visible && !m.material.techs.some((t) => t.default))
    if (noDefault.length && paramOf(p, 'print'))
      warnings.push({ paramId: mp.id, tab: 'params', text: `Матеріал: у ${noDefault.length} позиції номенклатури не задано «Технологія друку за замовчуванням» — буде перша доступна` })
    for (const m of mats.filter((x) => x.material.stock <= 0)) warnings.push({ paramId: mp.id, tab: 'params', text: `«${m.material.name}» — відсутній на складі` })
  }

  const pp = paramOf(p, 'print')
  if (pp && mats.length && techsInMaterials(p, nom).every((t) => pp.disabled.includes(t.tech.id))) err('print', 'Технологія друку: для виробу не дозволено жодної технології')

  const cut = paramOf(p, 'cut')
  if (cut) {
    if (!cut.allowed.length) err('cut', 'Порізка: не дозволено жодного варіанта')
    if (cut.allowed.includes('cut_die') && !cut.stampId) err('cut', 'Порізка: для Die-cut не вибрано штамп')
  }
  const qty = paramOf(p, 'qty')
  if (qty && !qty.presets.length) err('qty', 'Кількість: немає жодного порогу')

  // tech requirements
  const t = p.tech
  if (t.bleed === null) err(null, 'Тех. вимоги: не задано вилети', 'tech')
  if (t.dpi === null) err(null, 'Тех. вимоги: не задано мін. роздільність', 'tech')
  if (!t.formats.length) err(null, 'Тех. вимоги: не вибрано формати файлів', 'tech')
  const kiss = cut?.allowed.some((c) => c === 'cut_kiss_a3' || c === 'cut_kiss_a4' || c === 'cut_die')
  if (kiss && !t.cutLayer.trim()) err(null, 'Тех. вимоги: не задано шар контуру порізки для kiss-cut / die-cut', 'tech')
  const white = techsInMaterials(p, nom).some((x) => x.tech.id === 'toner_wcmy' && !pp?.disabled.includes('toner_wcmy'))
  if (white && !t.whiteLayer.trim()) err(null, 'Тех. вимоги: не задано шар білил для W+CMY', 'tech')

  // price must be computable for the min and the max quantity
  if (!errors.length) {
    const base = defaultConfig(p, nom)
    for (const q of [qty?.min ?? 1, Math.max(...(qty?.presets ?? [1]))]) {
      try {
        calculate(p, nom, { ...base, quantity: q, cutTypeId: base.cutTypeId ?? CUT_NONE })
      } catch (e) {
        err(null, `Ціна: не вдалося розрахувати для ${q} шт — ${(e as Error).message.toLowerCase()}`)
        break
      }
    }
  }
  return { errors, warnings }
}
