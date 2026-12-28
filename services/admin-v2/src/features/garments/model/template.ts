/** Templates and the nomenclature: which one an item takes, new sizes, what cannot be saved. Plain TS, also used by the mock API. */
import type { Fit, FitMeasurements, GarmentInput, GarmentSize, GarmentTemplate, MeasureKey, Measurements, Neck, ShirtShape, ShirtSide } from '../types'
import { fitted, type FittedPhoto, fromPhoto } from './photo'
import { STANDARD_SHIRT } from './shirt'

/** the characteristic of the nomenclature that names the size */
export const SIZE_ATTRIBUTE = 'Розмір'
/** shown in its own column of the journal */
export const SEX_ATTRIBUTE = 'Стать'
export const BASE_SIZE = 'M'

export const NECK_LABEL: Record<Neck, string> = { round: 'Кругла', v: 'V-подібна' }
export const FIT_LABEL: Record<Fit, string> = { straight: 'Прямий', waist: 'Приталений' }

/** a column of the table; the waist and the hem only of a fitted shirt */
export type ColumnKey = MeasureKey | keyof FitMeasurements
export interface MeasureColumn<K extends ColumnKey = ColumnKey> {
  key: K
  group: 'Виріб' | 'Горло' | 'Рукав'
  label: string
  min: number
  max: number
  /** between two neighbouring sizes while the table has only one row */
  step: number
}
export const MEASURES: MeasureColumn<MeasureKey>[] = [
  { key: 'width', group: 'Виріб', label: 'Ширина', min: 200, max: 1000, step: 30 },
  { key: 'length', group: 'Виріб', label: 'Довжина', min: 250, max: 1200, step: 20 },
  { key: 'shoulder', group: 'Виріб', label: 'Плечі', min: 180, max: 900, step: 20 },
  { key: 'neckWidth', group: 'Горло', label: 'Ширина', min: 80, max: 400, step: 5 },
  { key: 'neckDepth', group: 'Горло', label: 'Глибина', min: 50, max: 400, step: 3 },
  { key: 'sleeveLength', group: 'Рукав', label: 'Довжина', min: 60, max: 600, step: 7 },
  { key: 'sleeveWidth', group: 'Рукав', label: 'Ширина', min: 60, max: 400, step: 7 },
]
export const FIT_MEASURES: MeasureColumn<keyof FitMeasurements>[] = [
  { key: 'waist', group: 'Виріб', label: 'Талія', min: 200, max: 1000, step: 30 },
  { key: 'hem', group: 'Виріб', label: 'Низ', min: 200, max: 1000, step: 30 },
]
/** not in the table of a template with a photo: they come from it */
const FROM_PHOTO: ColumnKey[] = ['shoulder', 'neckDepth']
/** the columns a person fills */
export const columnsOf = (t: Pick<GarmentTemplate, 'fit' | 'photos'>): MeasureColumn[] =>
  MEASURES.flatMap((c): MeasureColumn[] => (t.photos?.front && FROM_PHOTO.includes(c.key) ? [] : c.key === 'width' && t.fit === 'waist' ? [c, ...FIT_MEASURES] : [c]))

export const shapeOf = (t: Pick<GarmentTemplate, 'neck' | 'fit'>, m: Omit<GarmentSize, 'size'>): ShirtShape => ({
  width: m.width,
  length: m.length,
  shoulder: m.shoulder,
  neckWidth: m.neckWidth,
  neckDepth: m.neckDepth,
  sleeveLength: m.sleeveLength,
  sleeveWidth: m.sleeveWidth,
  neck: t.neck,
  fit: t.fit,
  ...(t.fit === 'waist' && m.waist && m.hem ? { waist: m.waist, hem: m.hem } : {}),
})

/** M, or the middle of the table */
export const baseSize = (t: Pick<GarmentTemplate, 'sizes'>): GarmentSize => t.sizes.find((s) => s.size === BASE_SIZE) ?? t.sizes[Math.floor((t.sizes.length - 1) / 2)]

/** how the shoulders and the neck are filled when a table does not give them */
const SHOULDER_PART = 0.86
const NECK_DEPTH = 100
/** the waist when only the hem is known */
const WAIST_PART = 0.93
export function estimated(key: ColumnKey, width: number): number | undefined {
  if (key === 'shoulder') return Math.round((width * SHOULDER_PART) / 10) * 10
  if (key === 'neckDepth') return NECK_DEPTH
  if (key === 'waist') return Math.round(width * WAIST_PART)
  return key === 'hem' ? width : undefined
}

/** «XS–XXL» */
export const sizeRange = (t: Pick<GarmentTemplate, 'sizes'>) => (t.sizes.length > 1 ? `${t.sizes[0].size}–${t.sizes[t.sizes.length - 1].size}` : (t.sizes[0]?.size ?? '—'))

export interface GarmentItem {
  groupId: string
  attributes: Record<string, string>
}
export const templateFor = (all: GarmentTemplate[], item: GarmentItem | null | undefined) => (item ? all.find((t) => t.groupId === item.groupId && Object.entries(t.attributes).every(([k, v]) => item.attributes[k] === v)) : undefined)

export interface GarmentShape {
  shape: ShirtShape
  /** false — the standard shirt: distances to its edges are not shown */
  measured: boolean
  /** sides that are shown with the photo of the real shirt */
  photos?: Partial<Record<ShirtSide, FittedPhoto>>
}

/** photos with their scale, which comes from the row of the photographed size; without that row the drawing is shown */
export function photosOf(t: Pick<GarmentTemplate, 'photos' | 'sizes'>): GarmentShape['photos'] {
  const all = (['front', 'back'] as const).flatMap((side) => {
    const photo = t.photos?.[side]
    const row = photo && t.sizes.find((r) => r.size === photo.size)
    return photo && row?.width ? [[side, fitted(photo, row.width)] as const] : []
  })
  return all.length ? Object.fromEntries(all) : undefined
}
export function garmentShape(t: Pick<GarmentTemplate, 'neck' | 'fit' | 'photos' | 'sizes'>, row: GarmentSize): GarmentShape {
  const photos = photosOf(t)
  return { shape: shapeOf(t, row), measured: true, ...(photos ? { photos } : {}) }
}
/** measurements the brand does not give are kept in step with the photo of the front */
export function syncWithPhoto<T extends Pick<GarmentTemplate, 'photos' | 'sizes'>>(t: T): T {
  const front = photosOf(t)?.front
  // a half-typed number: the last values stay
  return front ? { ...t, sizes: t.sizes.map((r) => (MEASURES.some((c) => !FROM_PHOTO.includes(c.key) && measureError(c, r[c.key])) ? r : { ...r, ...fromPhoto(front, r) })) } : t
}
export function shapeFor(all: GarmentTemplate[], item: GarmentItem | null | undefined, size: string | null | undefined): GarmentShape {
  const t = templateFor(all, item)
  const m = t?.sizes.find((s) => s.size === size)
  return t && m ? garmentShape(t, m) : { shape: STANDARD_SHIRT, measured: false }
}

/** the item names its own size */
export const shapeOfItem = (all: GarmentTemplate[], item: GarmentItem | null | undefined) => shapeFor(all, item, item?.attributes[SIZE_ATTRIBUTE])

/** characteristics that link a template: all of the group except the colour and the size */
export const linkKeys = (g: { attributes: string[]; swatches: Record<string, unknown> }) => g.attributes.filter((a) => a !== SIZE_ATTRIBUTE && !(a in g.swatches))

type LinkedGroup = { id: string; attributes: string[]; swatches: Record<string, unknown> }
/** a group of clothes: its items have sizes, or a template already points at it */
export const hasGarments = (all: GarmentTemplate[], g: LinkedGroup) => g.attributes.includes(SIZE_ATTRIBUTE) || all.some((t) => t.groupId === g.id)

export interface GarmentLink {
  /** «Модель», «Стать» … */
  attributes: Record<string, string>
  template: GarmentTemplate | undefined
  /** sizes of the items the template has no measurements for */
  missingSizes: string[]
}
/** every model of the group with its template, in the order of the items; templates no item uses are at the end */
export function garmentLinks(all: GarmentTemplate[], g: LinkedGroup, items: { attributes: Record<string, string> }[]): GarmentLink[] {
  const keys = linkKeys(g)
  const models = new Map<string, { attributes: Record<string, string>; sizes: Set<string> }>()
  for (const i of items) {
    // an item without a model cannot be linked
    if (!keys.every((k) => i.attributes[k])) continue
    const id = JSON.stringify(keys.map((k) => i.attributes[k]))
    const m = models.get(id) ?? { attributes: Object.fromEntries(keys.map((k) => [k, i.attributes[k]])), sizes: new Set<string>() }
    if (i.attributes[SIZE_ATTRIBUTE]) m.sizes.add(i.attributes[SIZE_ATTRIBUTE])
    models.set(id, m)
  }
  const links = [...models.values()].map(({ attributes, sizes }): GarmentLink => {
    const template = templateFor(all, { groupId: g.id, attributes })
    return { attributes, template, missingSizes: template ? [...sizes].filter((s) => !template.sizes.some((r) => r.size === s)) : [] }
  })
  const unused = all.filter((t) => t.groupId === g.id && !links.some((l) => l.template?.id === t.id))
  return [...links, ...unused.map((t) => ({ attributes: t.attributes, template: t, missingSizes: [] }))]
}

/** a new template opened from the nomenclature: the group and the model are in the address */
export const newGarmentQuery = (groupId: string, attributes: Record<string, string>) => new URLSearchParams({ ...attributes, group: groupId }).toString()
/** null — no such group; values that the items do not have are dropped */
export function linkFromQuery(search: URLSearchParams, g: LinkedGroup | undefined, items: { attributes: Record<string, string> }[]): Pick<GarmentInput, 'groupId' | 'attributes'> | null {
  if (!g) return null
  const attributes = Object.fromEntries(linkKeys(g).flatMap((k) => (items.some((i) => i.attributes[k] && i.attributes[k] === search.get(k)) ? [[k, search.get(k)!]] : [])))
  return { groupId: g.id, attributes }
}

/** adds a size in its place of the nomenclature; the numbers continue the neighbouring rows */
export function addSize(rows: GarmentSize[], size: string, order: string[]): GarmentSize[] {
  if (rows.some((r) => r.size === size)) return rows
  const at = (s: string) => order.indexOf(s)
  const near = [...rows].sort((a, b) => Math.abs(at(a.size) - at(size)) - Math.abs(at(b.size) - at(size)))
  const [a, b] = near
  const m = Object.fromEntries(
    [...MEASURES, ...FIT_MEASURES].flatMap((c) => {
      const [x, y] = a ? [a[c.key], b?.[c.key]] : [STANDARD_SHIRT[c.key]]
      if (!a || !x) return x ? [[c.key, x]] : []
      const step = y ? (x - y) / (at(a.size) - at(b.size)) : c.step
      return [[c.key, Math.max(c.min, Math.min(c.max, Math.round(x + step * (at(size) - at(a.size)))))]]
    }),
  ) as unknown as Measurements
  return [...rows, { size, ...m }].sort((x, y) => at(x.size) - at(y.size))
}

export const measureError = (c: MeasureColumn, v: number | null): string | null => (v === null || !Number.isFinite(v) || v < c.min || v > c.max ? `Від ${c.min} до ${c.max} мм` : null)

/** what the drawing cannot be built from */
export function rowError(r: GarmentSize): string | null {
  const wrong = MEASURES.find((c) => measureError(c, r[c.key]))
  if (wrong) return `${r.size}, ${wrong.group.toLowerCase()}, ${wrong.label.toLowerCase()}: від ${wrong.min} до ${wrong.max} мм`
  if (r.neckWidth + 40 > r.shoulder) return `${r.size}: горло ширше за плечі`
  for (const c of FIT_MEASURES) if (r[c.key] !== undefined && measureError(c, r[c.key]!)) return `${r.size}, ${c.label.toLowerCase()}: від ${c.min} до ${c.max} мм`
  if (r.waist && r.waist > r.width) return `${r.size}: талія ширша за виріб`
  if (r.neckDepth > r.length / 2) return `${r.size}: горло глибше за половину виробу`
  return null
}

/** the first problem of a template, null — it can be saved */
export function templateError(t: GarmentInput, linked: string[]): string | null {
  if (!t.name.trim()) return 'Вкажіть назву'
  if (!t.groupId) return 'Виберіть групу номенклатури'
  const empty = linked.find((k) => !t.attributes[k])
  if (empty) return `Заповніть поле «${empty}»`
  if (!t.sizes.length) return 'Додайте хоча б один розмір'
  for (const r of t.sizes) {
    const e = rowError(r)
    if (e) return e
  }
  return null
}

/** plain colours of the group for the preview: a value with several colours gives each of them */
export function previewColors(swatches: Record<string, Record<string, string[]>> | undefined): { name: string; hex: string }[] {
  const all = Object.values(swatches ?? {}).flatMap((values) => Object.entries(values).flatMap(([name, hexes]) => hexes.map((hex, i) => ({ name: hexes.length > 1 ? `${name} ${i + 1}` : name, hex }))))
  return all.length ? all : [{ name: 'Білий', hex: '#ffffff' }]
}
