/** Import of templates: rows of the files → templates with their state. Plain TS, no screens. */
import type { SourceIndex } from '@/features/constructor/model/sources'
import { attributeValues } from '@/features/constructor/model/sources'
import { type ImportField, type Mapping, plain, records } from '@/features/import/columns'

import { MAIN_MARKS, MARK_LABEL, type MainMark, placeFromFile, pointsOf } from '../model/photo'
import { type ColumnKey, columnsOf, estimated, FIT_MEASURES, linkKeys, MEASURES, measureError, rowError, SEX_ATTRIBUTE, SIZE_ATTRIBUTE, syncWithPhoto, templateError } from '../model/template'
import type { GarmentInput, GarmentSize, GarmentTemplate, ShirtSide, SidePoints } from '../types'

export type Unit = 'cm' | 'mm'
export type FileKind = 'sizes' | 'points'
export const KIND_LABEL: Record<FileKind, string> = { sizes: 'Розміри', points: 'Точки' }

const COLUMNS = [...MEASURES, ...FIT_MEASURES]
/** other names of the measurements; single letters — the tables of Sol's */
const MEASURE_ALIASES: Record<ColumnKey, string[]> = {
  width: ['ширина', 'ширина виробу', 'виріб ширина', 'груди', 'width', 'chest', 'b'],
  length: ['довжина', 'довжина виробу', 'виріб довжина', 'length', 'a'],
  shoulder: ['плечі', 'ширина плечей', 'shoulder', 'shoulders'],
  neckWidth: ['горло ширина', 'ширина горла', 'горло', 'neck', 'neck width', 'd'],
  neckDepth: ['горло глибина', 'глибина горла', 'neck depth'],
  sleeveLength: ['рукав довжина', 'довжина рукава', 'рукав', 'sleeve', 'sleeve length', 'c'],
  sleeveWidth: ['рукав ширина', 'ширина рукава', 'sleeve width', 'e'],
  waist: ['талія', 'waist', 'f'],
  hem: ['низ', 'hem', 'g'],
}
const REQUIRED: ColumnKey[] = ['width', 'length', 'neckWidth', 'sleeveLength', 'sleeveWidth']
const NAME: ImportField = { key: 'name', label: 'Лекало', aliases: ['лекало', 'назва', 'модель', 'name', 'model', 'product'], required: true }
const attrKey = (name: string) => `attr:${name}`
const ATTR_ALIASES: Record<string, string[]> = { [SEX_ATTRIBUTE]: ['sex', 'gender'], Модель: ['model'] }

/** characteristics of the groups with clothes that link a template: «Модель», «Стать» */
export const garmentGroups = (ix: SourceIndex) => ix.src.groups.filter((g) => g.attributes.includes(SIZE_ATTRIBUTE))
export const linkNames = (ix: SourceIndex) => [...new Set(garmentGroups(ix).flatMap(linkKeys))]

export function fieldsOf(kind: FileKind, ix: SourceIndex): ImportField[] {
  if (kind === 'points')
    return [
      NAME,
      { key: 'side', label: 'Сторона', aliases: ['сторона', 'side'], required: true },
      { key: 'point', label: 'Точка', aliases: ['точка', 'мітка', 'point'], required: true },
      { key: 'x', label: 'X, %', aliases: ['x %', 'x', 'х %'], required: true },
      { key: 'y', label: 'Y, %', aliases: ['y %', 'y', 'у %'], required: true },
      { key: 'state', label: 'Стан', aliases: ['стан', 'state', 'status'] },
    ]
  return [
    NAME,
    ...linkNames(ix).map((n) => ({ key: attrKey(n), label: n === 'Модель' ? 'Модель у номенклатурі' : n, aliases: [plain(n), ...(ATTR_ALIASES[n] ?? [])] })),
    { key: 'size', label: SIZE_ATTRIBUTE, aliases: ['розмір', 'size'], required: true },
    ...COLUMNS.map((c) => ({ key: c.key, label: FIT_MEASURES.some((f) => f.key === c.key) ? c.label : `${c.group}: ${c.label.toLowerCase()}`, aliases: MEASURE_ALIASES[c.key], required: REQUIRED.includes(c.key) })),
  ]
}
export const guessKind = (headers: string[]): FileKind => {
  const names = headers.map(plain)
  return names.some((n) => ['точка', 'мітка', 'point'].includes(n)) ? 'points' : 'sizes'
}

const num = (s: string | undefined) => {
  const m = (s ?? '').replace(/[\s\u00a0]/g, '').replace(',', '.').match(/^-?\d+(\.\d+)?/)
  return m ? Number(m[0]) : null
}
/** the header says it, or no measurement of a shirt in centimetres reaches 200 */
export function guessUnit(headers: string[], rows: string[][], m: Mapping): Unit {
  const measured = m.flatMap((k, i) => (COLUMNS.some((c) => c.key === k) ? [i] : []))
  if (measured.some((i) => /(мм|mm)\s*\.?$/i.test(headers[i]))) return 'mm'
  if (measured.some((i) => /(см|cm)\s*\.?$/i.test(headers[i]))) return 'cm'
  return rows.every((r) => measured.every((i) => (num(r[i]) ?? 0) < 200)) ? 'cm' : 'mm'
}

export interface DraftRow {
  size: string
  /** millimetres, only what the file or a person gives; 0 — empty or broken */
  values: Partial<Record<ColumnKey, number>>
}
/** a template as the files give it; the person corrects the link and the numbers */
export interface Draft {
  key: string
  name: string
  groupId: string
  attributes: Record<string, string>
  rows: DraftRow[]
  points: Partial<Record<ShirtSide, SidePoints>>
  /** what is wrong with the file itself */
  problem?: string
}
export interface SheetInput {
  kind: FileKind
  rows: string[][]
  mapping: Mapping
  unit: Unit
}

/** Sol's and Sol’s are one name */
const same = (a: string, b: string) => plain(a) === plain(b)
const SEX_WORDS: Record<string, string[]> = { чоловіча: ['men', 'mens', 'man', 'male', 'чол', 'чоловічий'], жіноча: ['women', 'womens', 'woman', 'female', 'жін', 'жіночий'], унісекс: ['unisex'] }
const pick = (values: string[], raw: string) => values.find((v) => same(v, raw)) ?? values.find((v) => SEX_WORDS[plain(v)]?.includes(plain(raw)))
/** a value of the nomenclature that stands in the name as a word: «Legacy» of «Sol’s Legacy» */
const inName = (values: string[], name: string) => [...values].sort((a, b) => b.length - a.length).find((v) => ` ${plain(name)} `.includes(` ${plain(v)} `))
const valuesOf = (ix: SourceIndex, groupId: string, key: string) => attributeValues(ix, [{ groupId, excludedItemIds: [] }], key)
/** XXL and 2XL are one size */
const sizeKey = (s: string) => plain(s).replace(/^(x{2,})(?=l$|s$)/, (x) => `${x.length}x`)

function linkOf(name: string, given: Record<string, string>, ix: SourceIndex): Pick<Draft, 'groupId' | 'attributes'> {
  const all = garmentGroups(ix).map((g) => ({
    groupId: g.id,
    attributes: Object.fromEntries(
      linkKeys(g).flatMap((k) => {
        const values = valuesOf(ix, g.id, k)
        const v = (given[k] ? pick(values, given[k]) : undefined) ?? inName(values, `${given[k] ?? ''} ${name}`)
        return v ? [[k, v]] : []
      }),
    ),
  }))
  const best = [...all].sort((a, b) => Object.keys(b.attributes).length - Object.keys(a.attributes).length)[0]
  return best && (all.length === 1 || Object.keys(best.attributes).length) ? best : { groupId: '', attributes: {} }
}

const SIDES: [ShirtSide, string[]][] = [
  ['front', ['перед', 'front']],
  ['back', ['спина', 'зад', 'back']],
]
const markOf = (s: string): MainMark | undefined => MAIN_MARKS.find((k) => same(MARK_LABEL[k], s) || k === s)

export function draftsOf(files: SheetInput[], templates: GarmentTemplate[], ix: SourceIndex): Draft[] {
  const names = linkNames(ix)
  const out = new Map<string, Draft & { raw: string }>()
  const draft = (raw: string, given: Record<string, string>) => {
    const key = [raw, ...names.map((n) => given[n] ?? '')].map(plain).join('|')
    const known = out.get(key)
    if (known) return known
    const own = templates.find((t) => same(t.name, raw))
    const link = own && !Object.values(given).some(Boolean) ? { groupId: own.groupId, attributes: own.attributes } : linkOf(raw, given, ix)
    const d: Draft & { raw: string } = { key, raw, name: raw, ...link, rows: [], points: {} }
    out.set(key, d)
    return d
  }
  for (const f of files.filter((x) => x.kind === 'sizes')) {
    const k = f.unit === 'cm' ? 10 : 1
    for (const r of records(f.rows, f.mapping)) {
      // a merged cell of a spreadsheet leaves the next names empty; a line without a size is a heading or a note
      if (!r.name || !r.size) continue
      const d = draft(r.name, Object.fromEntries(names.map((n) => [n, r[attrKey(n)] ?? ''])))
      const order = d.groupId ? valuesOf(ix, d.groupId, SIZE_ATTRIBUTE) : []
      const size = order.find((s) => sizeKey(s) === sizeKey(r.size)) ?? r.size.toUpperCase()
      if (d.rows.some((x) => x.size === size)) d.problem = `Розмір ${size} є у файлі двічі`
      else d.rows.push({ size, values: Object.fromEntries(COLUMNS.flatMap((c) => (r[c.key] ? [[c.key, Math.round((num(r[c.key]) ?? 0) * k)]] : []))) })
    }
  }
  // «Imperial» for men and for women, in the file or already there: the sex is added to the name
  const list = [...out.values()]
  for (const d of list) {
    const sex = d.attributes[SEX_ATTRIBUTE]
    const model = JSON.stringify(sorted({ ...d.attributes, [SEX_ATTRIBUTE]: '' }))
    const other = templates.some((t) => t.groupId === d.groupId && t.attributes[SEX_ATTRIBUTE] !== sex && JSON.stringify(sorted({ ...t.attributes, [SEX_ATTRIBUTE]: '' })) === model)
    if (sex && !plain(d.raw).includes(plain(sex)) && (other || list.some((x) => x !== d && same(x.raw, d.raw)))) d.name = `${d.raw} ${sex.toLowerCase()}`
  }
  for (const f of files.filter((x) => x.kind === 'points'))
    for (const r of records(f.rows, f.mapping)) {
      if (!r.name) continue
      const d = list.find((x) => same(x.name, r.name)) ?? list.find((x) => same(x.raw, r.name)) ?? draft(r.name, {})
      const side = SIDES.find(([, words]) => words.includes(plain(r.side ?? '')))?.[0]
      const mark = markOf(r.point ?? '')
      if (!side || !mark) {
        d.problem = side ? `Невідома точка «${r.point ?? ''}»` : `Невідома сторона «${r.side ?? ''}»`
        continue
      }
      if (/^(не|no)/.test(plain(r.state ?? '')) || (!r.x && !r.y)) continue
      const [x, y] = [num(r.x), num(r.y)]
      if (x === null || y === null || x < 0 || x > 100 || y < 0 || y > 100) d.problem = `${MARK_LABEL[mark]}: X і Y від 0 до 100 %`
      else d.points[side] = { ...d.points[side], [mark]: [x, y] }
    }
  return [...out.values()].map((d) => ({ key: d.key, name: d.name, groupId: d.groupId, attributes: d.attributes, rows: d.rows, points: d.points, ...(d.problem ? { problem: d.problem } : {}) }))
}

export type DraftState = 'new' | 'update' | 'same' | 'error'
export interface Checked {
  draft: Draft
  state: DraftState
  error: string | null
  /** the template of this model that is already there */
  existing: GarmentTemplate | undefined
  template: GarmentInput
  /** «M:shoulder» — not in the file and not entered */
  estimated: Set<string>
}

const inputOf = ({ name, groupId, attributes, neck, fit, sizes, photos, points }: GarmentTemplate): GarmentInput => ({ name, groupId, attributes, neck, fit, sizes, ...(photos ? { photos } : {}), ...(points ? { points } : {}) })

function withPoints(t: GarmentInput, points: Draft['points']): GarmentInput {
  let next = t
  for (const side of ['front', 'back'] as const) {
    const from = points[side]
    if (!from) continue
    const photo = next.photos?.[side]
    next = photo ? { ...next, photos: { ...next.photos, [side]: placeFromFile(photo, from) } } : { ...next, points: { ...next.points, [side]: { ...next.points?.[side], ...from } } }
  }
  return next
}

function checkOne(d: Draft, templates: GarmentTemplate[], ix: SourceIndex): Checked {
  const group = ix.groups.get(d.groupId)
  const keys = group ? linkKeys(group) : []
  const existing = keys.every((k) => d.attributes[k]) ? templates.find((t) => t.groupId === d.groupId && keys.every((k) => t.attributes[k] === d.attributes[k])) : undefined
  const fit = d.rows.length ? (d.rows.every((r) => r.values.waist && r.values.hem) ? 'waist' : (existing?.fit ?? 'straight')) : (existing?.fit ?? 'straight')
  const guessed = new Set<string>()
  const fromPhoto = Boolean(existing?.photos?.front)
  const rows = d.rows.map((r): GarmentSize => {
    const old = existing?.sizes.find((s) => s.size === r.size)
    const width = r.values.width ?? old?.width ?? 0
    const value = (c: ColumnKey) => {
      const v = r.values[c] ?? old?.[c]
      if (v !== undefined) return v
      const e = estimated(c, width)
      if (e !== undefined && !(fromPhoto && (c === 'shoulder' || c === 'neckDepth'))) guessed.add(`${r.size}:${c}`)
      return e ?? 0
    }
    return { size: r.size, ...Object.fromEntries([...MEASURES, ...(fit === 'waist' ? FIT_MEASURES : [])].map((c) => [c.key, value(c.key)])) } as unknown as GarmentSize
  })
  const order = d.groupId ? valuesOf(ix, d.groupId, SIZE_ATTRIBUTE) : []
  const at = (s: string) => (order.includes(s) ? order.indexOf(s) : order.length)
  const kept = (existing?.sizes ?? []).filter((s) => !rows.some((r) => r.size === s.size))
  const base: GarmentInput = existing ? inputOf(existing) : { name: d.name.trim(), groupId: d.groupId, attributes: Object.fromEntries(keys.flatMap((k) => (d.attributes[k] ? [[k, d.attributes[k]]] : []))), neck: 'round', fit, sizes: [] }
  // a fitted shirt has the waist and the hem in every row
  const old = fit === 'waist' ? kept.map((r) => ({ ...r, waist: r.waist ?? estimated('waist', r.width), hem: r.hem ?? r.width })) : kept
  const template = syncWithPhoto(withPoints({ ...base, fit, sizes: [...old, ...rows].sort((a, b) => at(a.size) - at(b.size)) }, d.points))

  const twin = templates.find((t) => t !== existing && same(t.name, template.name))
  // the row that is wrong is named even when the photo has just moved its shoulders
  const row = rows.map(rowError).find(Boolean)
  const error = d.problem ?? (!d.rows.length && !existing ? 'Немає розмірів для цього лекала' : (row ?? templateError(template, keys) ?? (twin ? 'Лекало з такою назвою вже є' : null)))
  const state = error ? 'error' : !existing ? 'new' : JSON.stringify(sorted(inputOf(existing))) === JSON.stringify(sorted(template)) ? 'same' : 'update'
  return { draft: d, state, error, existing, template, estimated: guessed }
}
/** the order of the keys does not matter */
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v)

export function check(drafts: Draft[], templates: GarmentTemplate[], ix: SourceIndex): Checked[] {
  const all = drafts.map((d) => checkOne(d, templates, ix))
  const link = (c: Checked) => JSON.stringify([c.template.groupId, sorted(c.template.attributes)])
  return all.map((c, i) => {
    if (c.error) return c
    const first = all.findIndex((x) => !x.error && (link(x) === link(c) || same(x.template.name, c.template.name)))
    return first < i ? { ...c, state: 'error', error: `Та сама модель, що й «${all[first].draft.name}»` } : c
  })
}

/** columns of the table a person corrects */
export const checkColumns = (c: Checked) => columnsOf(c.template)
export const cellError = (c: Checked, r: GarmentSize, key: ColumnKey) => {
  const column = checkColumns(c).find((x) => x.key === key)
  return column ? measureError(column, r[key] ?? 0) : null
}
export const pointCount = (d: Draft) => Object.values(d.points).reduce((n, p) => n + Object.keys(p).length, 0)

// ---- samples: the first template as files that can be imported back

const cm = (v: number | undefined) => (v === undefined ? '' : v / 10)
export function sizesSample(t: GarmentTemplate | undefined, ix: SourceIndex): (string | number)[][] {
  const names = linkNames(ix)
  const head = ['Лекало', ...names, SIZE_ATTRIBUTE, ...COLUMNS.map((c) => `${FIT_MEASURES.some((f) => f.key === c.key) ? c.label : `${c.group} ${c.label.toLowerCase()}`}, см`)]
  return [head, ...(t?.sizes ?? []).map((r) => [t!.name, ...names.map((n) => t!.attributes[n] ?? ''), r.size, ...COLUMNS.map((c) => cm(r[c.key]))])]
}
export function pointsSample(t: GarmentTemplate | undefined): (string | number)[][] {
  const head = ['Лекало', 'Сторона', 'Точка', 'X, %', 'Y, %', 'Стан']
  if (!t) return [head]
  const sides: [ShirtSide, string][] = [['front', 'Перед'], ['back', 'Спина']]
  return [
    head,
    ...sides.flatMap(([side, label]) => {
      const photo = t.photos?.[side]
      const p = photo ? pointsOf(photo) : (t.points?.[side] ?? {})
      return MAIN_MARKS.map((k) => [t.name, label, MARK_LABEL[k], p[k]?.[0] ?? '', p[k]?.[1] ?? '', p[k] ? 'розставлено' : 'не розставлено'])
    }),
  ]
}
/** values a link can take */
export const linkValues = valuesOf
