/**
 * Validation of a product before it is enabled (Cnst-Validate). Errors block «Увімкнено»; warnings
 * («залишок 0», «машина в ремонті») do not. Plain TS — run by the mock backend.
 */
import { METHOD_NAMES } from '@/lib/calculation/methods'

import type { CalcValues, Example, ExampleResult, Issue, OptionsConfig, Product, Range, SourceItem, ValidationResult, WorkGroup } from '../types'
import { rowPrices, runProduct, totalWithPrices, defaultValues } from './inputs'
import { ALL_VARS, getParam, paramLabel } from './params'
import { available, availableCoatings, enabledItems, optionRows, optionsOf, variantItems, type SourceIndex } from './sources'

const TOLERANCE = 0.01
const EXTRA_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const money = (x: number) => x.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const RESERVED = new Set<string>([...ALL_VARS, ...METHOD_NAMES, 'Math', 'result'])

/** name of an extra-nomenclature variable: Latin, unique, not reserved; null — OK */
export function extraNameError(name: string, others: string[]): string | null {
  if (!EXTRA_NAME.test(name)) return 'Лише латиниця, цифри й _'
  if (RESERVED.has(name)) return 'Імʼя зарезервоване'
  if (others.includes(name)) return 'Імʼя вже зайняте'
  return null
}

/** recalculation of one control example: ✓ matches, «ціни змінились» (stored prices match), ✕ otherwise */
export function checkExample(p: Product, ex: Example, ix: SourceIndex, code = p.calculation.code): ExampleResult {
  const out = runProduct(p, ex.values, ix, code)
  if (out.error) return { id: ex.id, total: null, status: 'error', prices: {} }
  const prices = rowPrices(out)
  if (ex.expected == null) return { id: ex.id, total: out.total, status: 'ok', prices }
  if (Math.abs(out.total - ex.expected) <= TOLERANCE + 1e-9) return { id: ex.id, total: out.total, status: 'ok', prices }
  const stored = totalWithPrices(out, ex.prices)
  const changed = Object.keys(ex.prices).length > 0 && Math.abs(stored - ex.expected) <= TOLERANCE + 1e-9
  return { id: ex.id, total: out.total, status: changed ? 'prices' : 'mismatch', prices }
}

function rangeIssues(label: string, r: Range & { default?: number }, unit: string): string[] {
  const out: string[] = []
  if (!(r.step > 0)) out.push(`${label}: крок має бути більшим за 0`)
  if (r.min > r.max) out.push(`${label}: мінімум більший за максимум`)
  if (r.default != null && (r.default < r.min || r.default > r.max)) out.push(`${label}: значення за замовчуванням ${r.default} ${unit} поза межами ${r.min}–${r.max}`)
  return out
}

export function validateProduct(p: Product, ix: SourceIndex): ValidationResult {
  const errors: Issue[] = []
  const warnings: Issue[] = []
  const err = (text: string, tab: Issue['tab'], extra: Partial<Issue> = {}) => errors.push({ text, tab, ...extra })
  const warn = (text: string, tab: Issue['tab'], extra: Partial<Issue> = {}) => warnings.push({ text, tab, ...extra })
  const t = p.templateKey

  // ---- main
  if (!p.name.trim()) err('Основне · вкажіть назву', 'main')
  if (!p.categoryId) err('Основне · виберіть категорію', 'main')
  if (!t) err('Основне · виберіть шаблон', 'main')

  // ---- parameters
  const printOptionsIssue = (label: string, items: SourceItem[], cfg: OptionsConfig | undefined, type: Issue['paramType']) => {
    if (!cfg) return
    // materials without an enabled print option, by group
    const byGroup = new Map<string, number>()
    for (const m of items) {
      const opts = optionsOf(ix, 'print', m).filter((o) => o.locked || !cfg.disabledOptionKeys.includes(o.key))
      if (!opts.length) byGroup.set(m.groupId, (byGroup.get(m.groupId) ?? 0) + 1)
    }
    for (const [g, n] of byGroup) err(`${label} · ${ix.groups.get(g)?.name ?? g}: ${n} ${n === 1 ? 'позиція' : n < 5 ? 'позиції' : 'позицій'} без обладнання друку`, 'params', { paramType: type })
  }
  const optionIssues = (label: string, items: SourceItem[], cfg: OptionsConfig, kind: 'print' | 'cut', type: Issue['paramType']) => {
    const rows = optionRows(ix, kind, items, cfg)
    if (cfg.required && !rows.some((r) => r.enabled)) err(`${label}: немає жодної увімкненої опції`, 'params', { paramType: type })
    if (cfg.defaultOptionKey && !rows.some((r) => r.key === cfg.defaultOptionKey && r.enabled)) err(`${label}: опція за замовчуванням «${cfg.defaultOptionKey}» вимкнена або недоступна`, 'params', { paramType: type })
    for (const r of rows.filter((x) => x.enabled)) {
      for (const m of items) {
        const o = optionsOf(ix, kind, m).find((x) => x.key === r.key)
        if (o && o.option.prices.every((x) => !(x > 0))) {
          err(`${label}: немає ціни для «${r.name}» (${o.machine.shortName})`, 'params', { paramType: type })
          break
        }
      }
    }
  }
  // the client's own paper costs nothing on purpose
  const noPrice = (item: SourceItem) => !item.customerOwned && item.prices.every((x) => !(x > 0))
  const materialIssues = (label: string, items: SourceItem[], defaultId: number | null, type: Issue['paramType']) => {
    if (!items.length) err(`${label}: немає жодної увімкненої позиції`, 'params', { paramType: type })
    if (defaultId != null && !items.some((i) => i.id === defaultId)) err(`${label}: позиція за замовчуванням вимкнена`, 'params', { paramType: type })
    for (const i of items.filter(noPrice)) err(`${label}: немає ціни для «${i.name}»`, 'params', { paramType: type })
    for (const i of items.filter((x) => available(x) === 0 && !x.customerOwned)) warn(`«${i.name}»: залишок 0`, 'params', { paramType: type })
  }
  const workIssues = (label: string, groups: WorkGroup[], type: Issue['paramType']) => {
    for (const g of groups) {
      const name = `${label} · ${ix.groups.get(g.groupId)?.name ?? g.groupId}`
      const items = enabledItems(ix, [g])
      if (!items.length) err(`${name}: немає жодної увімкненої позиції`, 'params', { paramType: type })
      if (g.defaultItemId != null && !items.some((i) => i.id === g.defaultItemId)) err(`${name}: позиція за замовчуванням вимкнена`, 'params', { paramType: type })
      if (g.askCount && g.defaultCount > g.maxCount) err(`${name}: типове значення більше за максимум`, 'params', { paramType: type })
      if (g.askCount && g.defaultCount < 1) err(`${name}: типове значення менше за 1`, 'params', { paramType: type })
      for (const i of items.filter(noPrice)) err(`${name}: немає ціни для «${i.name}»`, 'params', { paramType: type })
    }
  }

  const usedMachines = new Set<string>()
  for (const prm of p.params) {
    const label = paramLabel(prm.type, t)
    const type = prm.type
    switch (prm.type) {
      case 'size': {
        const f = prm.fields
        if (!(f.width.enabled && f.height.enabled) && !f.diameter.enabled) err(`${label}: увімкніть ширину й висоту або діаметр`, 'params', { paramType: type })
        for (const [k, fl] of Object.entries(f)) if (fl.enabled) rangeIssues(`${label} · ${k}`, fl, 'мм').forEach((x) => err(x, 'params', { paramType: type }))
        for (const pr of prm.presets) {
          const inside = (k: 'width' | 'height' | 'diameter' | 'radius') => !f[k].enabled || (pr[k] >= f[k].min && pr[k] <= f[k].max)
          if (!inside('width') || !inside('height') || !inside('diameter')) err(`${label}: частий розмір «${pr.name || `${pr.width} × ${pr.height}`}» поза межами`, 'params', { paramType: type })
        }
        if (!prm.allowCustom && !prm.presets.length) err(`${label}: додайте частий розмір або дозвольте довільний`, 'params', { paramType: type })
        break
      }
      case 'material': {
        const items = enabledItems(ix, prm.groups)
        materialIssues(label, items, prm.defaultItemId, type)
        printOptionsIssue(label, items, getParam(p, 'print'), type)
        break
      }
      case 'print':
      case 'cut': {
        const items = getParam(p, 'material') ? enabledItems(ix, getParam(p, 'material')!.groups) : getParam(p, 'shirt') ? variantItems(ix, getParam(p, 'shirt')!) : []
        optionIssues(label, items, prm, prm.type, type)
        if (prm.type === 'print')
          for (const m of items) for (const o of optionsOf(ix, 'print', m)) if (o.locked || !prm.disabledOptionKeys.includes(o.key)) usedMachines.add(o.machine.id)
        break
      }
      case 'coating': {
        const mats = getParam(p, 'material') ? enabledItems(ix, getParam(p, 'material')!.groups) : []
        if (prm.defaultItemId != null && !mats.some((m) => availableCoatings(ix, m, prm).some((c) => c.id === prm.defaultItemId))) err(`${label}: покриття за замовчуванням вимкнене`, 'params', { paramType: type })
        break
      }
      case 'post':
      case 'custom':
        workIssues(label, prm.groups, type)
        break
      case 'quantity':
      case 'sets': {
        rangeIssues(label, prm, 'шт').forEach((x) => err(x, 'params', { paramType: type }))
        if (prm.step > 0 && (prm.default - prm.min) % prm.step !== 0) err(`${label}: значення за замовчуванням не кратне кроку`, 'params', { paramType: type })
        if (prm.multiRun.enabled)
          for (const q of prm.multiRun.presets)
            if (q < prm.min || q > prm.max || (prm.step > 0 && (q - prm.min) % prm.step !== 0)) err(`${label}: типова кількість ${q} поза межами або не кратна кроку`, 'params', { paramType: type })
        break
      }
      case 'cover':
      case 'block':
      case 'insert': {
        rangeIssues(`${label} · сторінки`, prm.pages, 'стор').forEach((x) => err(x, 'params', { paramType: type }))
        const items = enabledItems(ix, prm.material.groups)
        materialIssues(`${label} · матеріал`, items, prm.material.defaultItemId, type)
        printOptionsIssue(`${label} · матеріал`, items, prm.print, type)
        optionIssues(`${label} · друк`, items, prm.print, 'print', type)
        break
      }
      case 'binding': {
        const on = prm.items.filter((i) => i.enabled)
        if (!on.length) err(`${label}: немає жодного увімкненого варіанта`, 'params', { paramType: type })
        if (prm.defaultItemId != null && !on.some((i) => i.itemId === prm.defaultItemId)) err(`${label}: варіант за замовчуванням вимкнений`, 'params', { paramType: type })
        for (const i of on) {
          const name = ix.items.get(i.itemId)?.name ?? String(i.itemId)
          if (i.minPages > i.maxPages) err(`${label} · ${name}: мінімум сторінок більший за максимум`, 'params', { paramType: type })
          if (!(i.multiple > 0)) err(`${label} · ${name}: кратність має бути більшою за 0`, 'params', { paramType: type })
          const item = ix.items.get(i.itemId)
          if (item && noPrice(item)) err(`${label}: немає ціни для «${name}»`, 'params', { paramType: type })
        }
        break
      }
      case 'shirt':
      case 'cup': {
        const items = variantItems(ix, prm)
        materialIssues(label, items, prm.type === 'cup' ? prm.defaultItemId : null, type)
        if (prm.type === 'shirt') printOptionsIssue(label, items, getParam(p, 'print'), type)
        break
      }
      case 'places':
        if (!prm.items.some((i) => i.enabled)) err(`${label}: увімкніть хоча б одне положення`, 'params', { paramType: type })
        for (const i of prm.items.filter((x) => x.enabled)) if (!(i.maxWidth > 0 && i.maxHeight > 0)) err(`${label}: вкажіть найбільший розмір друку`, 'params', { paramType: type })
        break
      case 'stretch':
        if (prm.wrapMm < 0) err(`${label}: підворот не може бути відʼємним`, 'params', { paramType: type })
        if (!prm.frames.some((f) => f.enabled)) err(`${label}: увімкніть хоча б один підрамник`, 'params', { paramType: type })
        break
      case 'fixing':
        if (prm.defaultItemId != null && !prm.items.some((i) => i.enabled && i.itemId === prm.defaultItemId)) err(`${label}: варіант за замовчуванням вимкнений`, 'params', { paramType: type })
        break
    }
  }
  for (const id of usedMachines) {
    const m = ix.machines.get(id)
    if (m?.status === 'repair') warn(`${m.shortName} у ремонті`, 'params', { paramType: 'print' })
  }

  // ---- calculation
  const values: CalcValues = defaultValues(p, ix)
  const out = runProduct(p, values, ix)
  if (out.error) err(`Розрахунок · рядок ${out.error.line}: ${lowerFirst(out.error.message)}`, 'calc', { line: out.error.line })
  const names: string[] = []
  for (const e of p.calculation.extras) {
    const bad = extraNameError(e.name, names)
    if (bad) err(`Розрахунок · додаткова номенклатура «${e.name}»: ${lowerFirst(bad)}`, 'calc')
    names.push(e.name)
    if (e.itemId == null) err(`Розрахунок · додаткова номенклатура «${e.name}»: виберіть позицію`, 'calc')
    else {
      const item = ix.items.get(e.itemId)
      if (!item) err(`Розрахунок · додаткова номенклатура «${e.name}»: позицію видалено з номенклатури`, 'calc')
      else if (noPrice(item)) err(`Розрахунок · немає ціни для «${item.name}»`, 'calc')
    }
    if (out.result && !(e.name in out.result)) warn(`Розрахунок · у result немає поля ${e.name}`, 'calc')
  }
  if (!out.error)
    for (const ex of p.calculation.examples) {
      const r = checkExample(p, ex, ix)
      if (r.status === 'mismatch' || r.status === 'error')
        err(`Розрахунок · приклад «${ex.label}»: очікується ${money(ex.expected ?? 0)} ₴, розраховано ${r.total == null ? '—' : `${money(r.total)} ₴`}`, 'calc')
      else if (r.status === 'prices') warn(`Розрахунок · приклад «${ex.label}»: ціни змінились`, 'calc')
    }

  // ---- tech
  const tech = p.tech
  if (tech.bleedMm < 0 || tech.gapMm < 0 || tech.makeready < 0) err('Тех. вимоги · виліт, відступ і приладка не можуть бути відʼємними', 'tech')
  if (tech.safeMm < 0 || tech.springZoneMm < 0 || tech.sizeToleranceMm < 0) err('Тех. вимоги · безпечна зона й допуск не можуть бути відʼємними', 'tech')
  if (!(tech.minDpi > 0)) err('Тех. вимоги · вкажіть мінімальну роздільність', 'tech')
  if (!(tech.tacMax > 0)) err('Тех. вимоги · вкажіть сумарне покриття (TAC)', 'tech')
  if (!tech.colorModels.length) err('Тех. вимоги · виберіть колірну модель', 'tech')
  if (!tech.formats.length) err('Тех. вимоги · виберіть формати файлів', 'tech')
  for (const r of tech.rules) if (!r.value.trim()) err(`Тех. вимоги · вимога за опцією «${r.optionKey.split(':').slice(1).join(':')}»: вкажіть значення`, 'tech')

  return { errors, warnings }
}

