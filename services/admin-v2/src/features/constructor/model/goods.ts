/** Goods with characteristics (T-shirts, cups) as the calculator picks them. Plain TS. */
import type { CalcValues, PlaceItem, PlaceKey, Product, SourceItem, VariantsParam } from '../types'
import { getParam } from './params'
import { attributeValues, type SourceIndex, variantItems } from './sources'

type Attributes = Record<string, string>
export type ShirtValue = NonNullable<CalcValues['shirt']>

/** the item with the new value of one characteristic that keeps the most of the others, the first ones first */
export function pickVariant(items: SourceItem[], order: string[], current: Attributes, key: string, value: string): SourceItem | undefined {
  const score = (i: SourceItem) => order.reduce((a, k, n) => (k !== key && i.attributes[k] === current[k] ? a + 2 ** (order.length - n) : a), 0)
  let best: SourceItem | undefined
  for (const i of items) if (i.attributes[key] === value && (!best || score(i) > score(best))) best = i
  return best
}

/** values of one characteristic among the items, in the order of the nomenclature */
export const valuesOf = (ix: SourceIndex, p: VariantsParam, items: SourceItem[], key: string) => attributeValues(ix, p.groups, key).filter((v) => items.some((i) => i.attributes[key] === v))

/** «Модель», «Колір» picked, then the table: rows × columns, no cell — no such item */
export function shirtTable(ix: SourceIndex, p: VariantsParam, shirt: ShirtValue) {
  const all = variantItems(ix, p)
  const choice = p.attributes.filter((a) => a.placement === 'choice')
  const row = p.attributes.find((a) => a.placement === 'rows')
  const col = p.attributes.find((a) => a.placement === 'columns')
  const fixed = all.filter((i) => choice.every((a) => !shirt.choice[a.key] || i.attributes[a.key] === shirt.choice[a.key]))
  return {
    all,
    choice,
    row,
    col,
    rows: row ? valuesOf(ix, p, fixed, row.key) : [''],
    cols: col ? valuesOf(ix, p, fixed, col.key) : [''],
    cell: (r: string, c: string) => fixed.find((i) => (!row || i.attributes[row.key] === r) && (!col || i.attributes[col.key] === c)),
  }
}

export function setCell(shirt: ShirtValue, itemId: number, quantity: number): ShirtValue {
  const cells = { ...shirt.cells }
  if (quantity > 0) cells[String(itemId)] = quantity
  else delete cells[String(itemId)]
  return { ...shirt, cells }
}

const choiceOf = (p: VariantsParam, i: SourceItem): Attributes => Object.fromEntries(p.attributes.filter((a) => a.placement === 'choice').map((a) => [a.key, i.attributes[a.key]]))

/** another model or colour: the quantities stay in the same rows and columns; sizes the new shirt does not have are dropped */
export function changeChoice(ix: SourceIndex, p: VariantsParam, shirt: ShirtValue, key: string, value: string): ShirtValue {
  const all = variantItems(ix, p)
  const next = pickVariant(all, p.attributes.map((a) => a.key), shirt.choice, key, value)
  if (!next) return shirt
  const choice = choiceOf(p, next)
  const cells: ShirtValue['cells'] = {}
  for (const [id, q] of Object.entries(shirt.cells)) {
    const want = { ...ix.items.get(Number(id))?.attributes, ...choice }
    const item = all.find((i) => p.attributes.every((a) => i.attributes[a.key] === want[a.key]))
    if (item) cells[String(item.id)] = q
  }
  return { choice, cells }
}

/** the site sells one shirt: the first filled cell */
export function singleShirt(ix: SourceIndex, p: VariantsParam, shirt: ShirtValue | undefined): { item: SourceItem | undefined; quantity: number } {
  const [id, quantity] = Object.entries(shirt?.cells ?? {}).find(([, q]) => q > 0) ?? []
  return { item: id ? ix.items.get(Number(id)) : variantItems(ix, p)[0], quantity: quantity ?? 1 }
}
export const setSingleShirt = (p: VariantsParam, item: SourceItem, quantity: number): ShirtValue => ({ choice: choiceOf(p, item), cells: { [String(item.id)]: Math.max(1, quantity) } })

/** what the site starts from: one T-shirt without a print, the design comes later */
export function siteValues(p: Pick<Product, 'params'>, v: CalcValues, ix: SourceIndex): CalcValues {
  const shirt = getParam(p, 'shirt')
  if (!shirt) return v
  const { item } = singleShirt(ix, shirt, v.shirt)
  return item ? { ...v, shirt: setSingleShirt(shirt, item, 1), places: [], design: null } : v
}

export const shirtsTotal = (v: CalcValues) => Object.values(v.shirt?.cells ?? {}).reduce((a, q) => a + (q || 0), 0)

/** «Чашки 180 мл», «Чашки 310 мл» → «180 мл», «310 мл»; one name stays as it is */
export function shortNames(names: string[]): string[] {
  const words = names.map((n) => n.split(' '))
  let k = 0
  while (names.length > 1 && words.every((w) => w.length > k + 1 && w[k] === words[0][k])) k++
  return words.map((w) => w.slice(k).join(' '))
}

/** «Підрамник 18 × 40 мм» of the group «Підрамник» → «18 × 40 мм» */
export function nameInGroup(ix: SourceIndex, id: number): string {
  const item = ix.items.get(id)
  if (!item) return `#${id}`
  const group = ix.groups.get(item.groupId)?.name ?? ''
  return group && item.name.startsWith(`${group} `) ? item.name.slice(group.length + 1) : item.name
}

/** colours of a characteristic when every value has one: such a field is drawn as swatches */
export function swatchesOf(ix: SourceIndex, p: VariantsParam, key: string, values: string[]): Record<string, string[]> | null {
  const all = Object.assign({}, ...p.groups.map((g) => ix.groups.get(g.groupId)?.swatches[key] ?? {})) as Record<string, string[]>
  return values.length && values.every((v) => all[v]?.length) ? all : null
}

/** the largest print of the front and back, for the scheme and the requirements */
export const maxPlace = (p: Pick<Product, 'params'>, key: PlaceKey = 'front'): PlaceItem | undefined => {
  const items = getParam(p, 'places')?.items.filter((i) => i.enabled) ?? []
  return items.find((i) => i.key === key) ?? (key === 'front' ? items[0] : undefined)
}

/** the characteristic drawn as swatches: the colour of the product */
export const colorKeyOf = (ix: SourceIndex, p: VariantsParam) => p.attributes.map((a) => a.key).find((k) => p.groups.some((g) => Object.keys(ix.groups.get(g.groupId)?.swatches[k] ?? {}).length > 0))
export function colorsOf(ix: SourceIndex, p: VariantsParam): { name: string; hex: string }[] {
  const key = colorKeyOf(ix, p)
  if (!key) return []
  const hex = Object.assign({}, ...p.groups.map((g) => ix.groups.get(g.groupId)?.swatches[key] ?? {})) as Record<string, string[]>
  return valuesOf(ix, p, variantItems(ix, p), key).flatMap((name) => (hex[name]?.length ? [{ name, hex: hex[name][0] }] : []))
}

/** the shirt a template («лекало») is looked up for */
export function shirtItem(ix: SourceIndex, param: VariantsParam | null | undefined, v: ShirtValue | undefined): Pick<SourceItem, 'groupId' | 'attributes'> | null {
  const item = param && singleShirt(ix, param, v).item
  return item ? { groupId: item.groupId, attributes: item.attributes } : null
}

/** hex of the chosen colour of the shirt */
export function shirtFill(ix: SourceIndex, param: VariantsParam | null | undefined, v: ShirtValue | undefined): string {
  const key = param && colorKeyOf(ix, param)
  const name = key ? (v?.choice[key] ?? singleShirt(ix, param, v).item?.attributes[key]) : null
  return (param && colorsOf(ix, param).find((c) => c.name === name)?.hex) ?? '#ffffff'
}
