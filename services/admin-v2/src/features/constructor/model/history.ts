/** «Хронологія змін» of a product: what a save has changed, in the words of the editor. Plain TS. */
import { formatInt } from '@/lib/format'

import { FONTS_LABEL, LEVEL_LABEL, optionKeyName, ORIENTATION_LABEL, COLOR_LABEL, FORMAT_LABEL, ruleOptions, ruleText } from '../editor/rules'
import { presetLabel } from '../editor/summary'
import { STATUS_LABEL } from '../labels'
import type { Param, Product, ProductChange, TechRule } from '../types'
import { paramLabel, PLACE_LABEL, SIZE_LABEL } from './params'
import type { SourceIndex } from './sources'

type Obj = Record<string, unknown>
type Rec = { [k: string]: string }
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** fields of the parameters and of «Тех. вимоги» */
const FIELD: Rec = {
  ...SIZE_LABEL,
  min: 'від',
  max: 'до',
  step: 'крок',
  default: 'за замовчуванням',
  defaultPreset: 'за замовчуванням',
  defaultItemId: 'за замовчуванням',
  defaultOptionKey: 'за замовчуванням',
  defaultFrameId: 'підрамник за замовчуванням',
  defaultParamId: 'за замовчуванням',
  defaultKeys: 'за замовчуванням',
  defaultCount: 'кількість за замовчуванням',
  maxCount: 'найбільша кількість',
  allowCustom: 'довільний розмір',
  onlyInStock: 'лише в наявності',
  showStock: 'показувати залишок',
  required: 'обовʼязково',
  optional: 'необовʼязкова',
  allowDifferentSides: 'різні плівки на сторонах',
  per: 'рахувати',
  askCount: 'вказувати кількість',
  dataFile: 'файл даних',
  repeatable: 'можна додати кілька разів',
  edgeMm: 'від краю, мм',
  multiRun: 'кілька тиражів',
  pages: 'сторінки',
  material: 'матеріал',
  print: 'друк',
  coating: 'покриття',
  type: 'вид',
  minPages: 'сторінок від',
  maxPages: 'сторінок до',
  multiple: 'кратність',
  placement: 'розташування',
  groupFieldName: 'назва поля групи',
  seamGapMm: 'відступ від шва, мм',
  pressId: 'термопрес',
  wrapMm: 'підворот, мм',
  bleedMm: 'Виліт, мм',
  gapMm: 'Відступ між виробами, мм',
  makeready: 'Приладка, арк',
  rotate: 'Поворот на аркуші',
  safeMm: 'Безпечна зона, мм',
  springZoneMm: 'Зона пружини, мм',
  sizeToleranceMm: 'Допуск розміру, мм',
  minDpi: 'Мін. роздільність, dpi',
  tacMax: 'Сумарне покриття (TAC), %',
  fonts: 'Шрифти',
  orientation: 'Орієнтація',
  colorModels: 'Колірна модель',
  formats: 'Формати',
}
/** wrappers whose own name says nothing */
const SILENT = new Set(['fields', 'groups', 'items', 'frames', 'attributes', 'options', 'enabled', 'presets'])
const VALUE: Record<string, Rec> = {
  per: { item: 'на виріб', sheet: 'на аркуш', order: 'на замовлення' },
  placement: { choice: 'вибір', rows: 'рядки', columns: 'стовпці' },
  type: { staple: 'скоба', glue: 'клей', spring: 'пружина' },
  fonts: FONTS_LABEL,
  orientation: ORIENTATION_LABEL,
  colorModels: COLOR_LABEL,
  formats: FORMAT_LABEL,
  defaultKeys: PLACE_LABEL,
}
/** lists of what is switched off: a new entry there is taken away from the product */
const OFF = new Set(['excludedItemIds', 'disabledItemIds', 'disabledOptionKeys', 'disabledValues'])
const DEFAULT_ID = new Set(['defaultItemId', 'defaultFrameId'])

function differ(ix: SourceIndex) {
  const out: ProductChange[] = []
  const itemName = (id: unknown) => ix.items.get(Number(id))?.name ?? `№ ${String(id)}`
  const option = (id: unknown) => [...ix.groups.values()].flatMap((g) => g.options).find((o) => o.id === id)

  /** what an entry of a list is called and recognized by */
  const nameOf = (x: Obj, group?: string): string | null => {
    if ('groupId' in x) return ix.groups.get(String(x.groupId))?.name ?? 'Група видалена'
    if ('itemId' in x) return itemName(x.itemId)
    if ('optionId' in x) return option(x.optionId)?.name ?? group ?? 'Опція'
    if ('key' in x) return PLACE_LABEL[x.key as keyof typeof PLACE_LABEL] ?? String(x.key)
    return null
  }
  const show = (key: string, v: unknown, owner: Obj): string => {
    if (v === null || v === undefined || v === '') return 'немає'
    if (typeof v === 'boolean') return key === 'rotate' ? (v ? 'дозволено' : 'заборонено') : v ? 'так' : 'ні'
    if (key === 'defaultPreset') return presetLabel((owner.presets as Parameters<typeof presetLabel>[0][])[Number(v)] ?? { name: '', width: 0, height: 0, diameter: 0 })
    if (DEFAULT_ID.has(key)) return itemName(v)
    if (key === 'pressId') return ix.machines.get(String(v))?.name ?? String(v)
    if (key === 'defaultParamId') return option(owner.optionId)?.params.find((p) => p.id === v)?.name ?? String(v)
    return VALUE[key]?.[String(v)] ?? (typeof v === 'number' ? (Number.isInteger(v) ? formatInt(v) : v.toLocaleString('uk-UA')) : String(v))
  }
  const push = (path: string[], c: Omit<ProductChange, 'label'>) => out.push({ label: path.join(' · '), ...c })
  const lists = (path: string[], added: string[], removed: string[]) => {
    if (added.length || removed.length) push(path, { ...(added.length ? { added } : {}), ...(removed.length ? { removed } : {}) })
  }

  function list(path: string[], key: string, a: unknown[], b: unknown[], owners: [Obj, Obj]) {
    const objects = [...a, ...b].every(isObj)
    if (objects && (key === 'presets' || nameOf(([...a, ...b][0] ?? {}) as Obj) === null)) {
      const label = (x: unknown) => presetLabel(x as Parameters<typeof presetLabel>[0])
      return lists(path, b.filter((x) => !a.some((y) => same(x, y))).map(label), a.filter((x) => !b.some((y) => same(x, y))).map(label))
    }
    if (objects) {
      const [was, now] = [a as Obj[], b as Obj[]]
      const id = (x: Obj) => String(x.groupId ?? x.itemId ?? x.optionId ?? x.key)
      const on = (x: Obj | undefined) => x !== undefined && x.enabled !== false
      const find = (l: Obj[], x: Obj) => l.find((y) => id(y) === id(x))
      const name = (x: Obj) => nameOf(x) ?? ''
      lists(path, now.filter((x) => on(x) && !on(find(was, x))).map(name), was.filter((x) => on(x) && !on(find(now, x))).map(name))
      for (const x of now) {
        const y = find(was, x)
        if (y) walk([...path, name(x)], { ...y, enabled: true }, { ...x, enabled: true })
      }
      const kept = (l: Obj[], other: Obj[]) => l.map(id).filter((k) => other.some((x) => id(x) === k))
      if (!same(kept(was, now), kept(now, was))) push([...path, 'порядок'], {})
      return
    }
    if (key === 'order') return void (same([...a].sort(), [...b].sort()) && push([...path, 'порядок'], {}))
    const label = (x: unknown) => (key === 'excludedItemIds' || key === 'disabledItemIds' ? itemName(x) : key === 'paramIds' ? (option(owners[1].optionId)?.params.find((p) => p.id === x)?.name ?? String(x)) : show(key, x, owners[1]))
    const plus = b.filter((x) => !a.includes(x)).map(label)
    const minus = a.filter((x) => !b.includes(x)).map(label)
    if (OFF.has(key)) lists(path, minus, plus)
    else lists(path, plus, minus)
  }

  function walk(path: string[], a: Obj, b: Obj) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const [x, y] = [a[key], b[key]]
      // the default size is an index: the same number may mean another size
      if (key === 'defaultPreset' ? show(key, x, a) === show(key, y, b) : same(x ?? null, y ?? null) || key === 'groupId') continue
      const quiet = SILENT.has(key) || OFF.has(key) || key === 'order' || key === 'paramIds'
      const next = quiet ? path : [...path, FIELD[key] ?? key]
      if (Array.isArray(x) && Array.isArray(y)) list(next, key, x, y, [a, b])
      else if (isObj(x) && isObj(y)) walk(next, x, y)
      // a whole block of settings is switched on or off
      else if (isObj(x) || isObj(y)) push(next, { from: isObj(x) ? 'увімкнено' : 'вимкнено', to: isObj(y) ? 'увімкнено' : 'вимкнено' })
      else if (key === 'enabled') push(next, { from: x ? 'увімкнено' : 'вимкнено', to: y ? 'увімкнено' : 'вимкнено' })
      else push(next, { from: show(key, x, a), to: show(key, y, b) })
    }
  }
  return { out, walk, push, lists, itemName }
}

/** Lines that are only in one of the texts, in their order. */
export function lineDiff(a: string, b: string): { added: string[]; removed: string[] } {
  const [x, y] = [a.split('\n'), b.split('\n')]
  const len = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0))
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) len[i][j] = x[i] === y[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1])
  const added: string[] = []
  const removed: string[] = []
  let i = 0
  let j = 0
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      i++
      j++
    } else if (j >= y.length || (i < x.length && len[i + 1][j] >= len[i][j + 1])) removed.push(x[i++])
    else added.push(y[j++])
  }
  const clean = (l: string[]) => l.map((s) => s.trim()).filter(Boolean)
  return { added: clean(added), removed: clean(removed) }
}

export function productChanges(was: Product, now: Product, ix: SourceIndex, categoryName: (id: string | null) => string): ProductChange[] {
  const d = differ(ix)
  const field = (label: string, a: string, b: string) => a !== b && d.push([label], { from: a || 'немає', to: b || 'немає' })
  field('Назва', was.name, now.name)
  field('Категорія', categoryName(was.categoryId), categoryName(now.categoryId))
  field('Стан', STATUS_LABEL[was.status], STATUS_LABEL[now.status])
  field('Опис', was.description, now.description)
  if (was.imageId !== now.imageId) d.push(['Фото'], { from: was.imageId ? 'є' : 'немає', to: now.imageId ? (was.imageId ? 'інше' : 'є') : 'немає' })
  if (was.icon !== now.icon) d.push(['Іконка'], {})

  const name = (p: Param) => paramLabel(p.type, now.templateKey)
  const has = (l: Param[], p: Param) => l.find((x) => x.type === p.type)
  d.lists(['Параметри'], now.params.filter((p) => !has(was.params, p)).map(name), was.params.filter((p) => !has(now.params, p)).map(name))
  for (const p of now.params) {
    const old = has(was.params, p)
    if (old) d.walk([name(p)], { ...old, type: '' } as Obj, { ...p, type: '' } as Obj)
  }
  const kept = (l: Param[], other: Param[]) => l.filter((p) => has(other, p)).map((p) => p.type)
  if (!same(kept(was.params, now.params), kept(now.params, was.params))) d.push(['Порядок параметрів'], {})

  const [c, k] = [was.calculation, now.calculation]
  if (c.code !== k.code) {
    const { added, removed } = lineDiff(c.code, k.code)
    d.push(['Код розрахунку'], { code: true, ...(added.length ? { added } : {}), ...(removed.length ? { removed } : {}) })
  }
  const only = <T,>(l: T[], other: T[], text: (x: T) => string) => l.filter((x) => !other.some((y) => same(x, y))).map(text)
  const extra = (x: { name: string; itemId: number | null }) => `${x.name}${x.itemId === null ? '' : ` = ${d.itemName(x.itemId)}`}`
  d.lists(['Додаткові змінні'], only(k.extras, c.extras, extra), only(c.extras, k.extras, extra))
  // prices of the day are stored with an example: only the values and the expected price are its change
  const example = (x: (typeof c.examples)[number]) => ({ label: x.label, values: x.values, expected: x.expected })
  const exampleText = (x: ReturnType<typeof example>) => `${x.label}${x.expected === null ? '' : ` → ${x.expected.toLocaleString('uk-UA')} ₴`}`
  const [e1, e2] = [c.examples.map(example), k.examples.map(example)]
  d.lists(['Контрольні приклади'], only(e2, e1, exampleText), only(e1, e2, exampleText))

  const { rules: r1, ...t1 } = was.tech
  const { rules: r2, ...t2 } = now.tech
  d.walk(['Тех. вимоги'], t1 as Obj, t2 as Obj)
  const options = [...ruleOptions(now, ix), ...ruleOptions(was, ix)]
  const rule = (r: TechRule) => `${options.find((o) => o.key === r.optionKey)?.label ?? optionKeyName(r.optionKey)}: ${ruleText(r)} (${LEVEL_LABEL[r.level].toLowerCase()})`
  d.lists(['Вимоги за опцією'], only(r2, r1, rule), only(r1, r2, rule))

  if (!same(was.view, now.view)) d.push(['Вигляд калькулятора'], {})
  return d.out
}
