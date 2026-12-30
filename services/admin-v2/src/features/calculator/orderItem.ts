/** A calculated product → a line of the order: the text of the parameters, the materials, the files it needs. Plain TS. */
import type { OrderItem, OrderItemFiles, OrderItemMaterial } from '@/components/order/types'
import { bindingOf } from '@/features/constructor/model/change'
import { shirtTable } from '@/features/constructor/model/goods'
import { askedOptions } from '@/features/constructor/model/inputs'
import { getParam } from '@/features/constructor/model/params'
import { designPlaces, designScene, placeId, placeName } from '@/features/constructor/model/places'
import { cutTypeOf, sizeText } from '@/features/constructor/model/requirements'
import { pickOption, type SourceIndex } from '@/features/constructor/model/sources'
import type { CalculateResponse, CalcValues, PartValues, Product, WorkValue } from '@/features/constructor/types'
import { layoutOk, layoutReady } from '@/features/designer/model/layouts'
import type { Consumption } from '@/features/stock/types'
import { formatInt } from '@/lib/format'

import type { Discount, ItemCalcConfig, LayoutFile, VdpFile } from './types'

type P = Pick<Product, 'params' | 'templateKey' | 'tech'>
const name = (ix: SourceIndex, id: number | null | undefined) => (id != null ? (ix.items.get(id)?.name ?? '') : '')

/** the main material: of the product, or of the block of a booklet */
export const mainMaterial = (v: CalcValues, ix: SourceIndex) => name(ix, v.materialId ?? v.parts?.cover?.materialId ?? v.cup?.itemId)

/** «Отвір 5 мм (ліво центр)» — the options are a snapshot text of the order */
export function workText(p: P, kind: 'post' | 'custom', w: WorkValue, ix: SourceIndex): string {
  const g = getParam(p, kind)?.groups.find((x) => x.groupId === w.groupId)
  const item = name(ix, w.itemId)
  if (!g || !item) return ''
  const group = ix.groups.get(w.groupId)?.name ?? ''
  const options = askedOptions(ix, g).flatMap(({ option, params }) => params.find((x) => x.id === w.options.find((o) => o.optionId === option.id)?.paramId)?.name.toLowerCase() ?? [])
  return `${group && group !== item ? `${group}: ${item.toLowerCase()}` : item}${g.askCount && w.count > 1 ? ` × ${w.count}` : ''}${options.length ? ` (${options.join(', ')})` : ''}`
}

const coatingText = (front: number | null | undefined, back: number | null | undefined, ix: SourceIndex) => (front == null ? '' : back != null && back !== front ? `${name(ix, front)} / ${name(ix, back)}` : name(ix, front))

/** the short line under the name: «Ø 50 мм · CMYK 4+0 · Kiss-cut · Мат 30 мкм» */
export function itemParams(p: P, v: CalcValues, ix: SourceIndex): string {
  const out: string[] = []
  if (getParam(p, 'size') && v.size) out.push(`${sizeText(v.size)}${v.size.radius > 0 && getParam(p, 'size')!.fields.radius.enabled ? `, R ${v.size.radius}` : ''}`)
  const print = getParam(p, 'print')
  /** a machine picked by hand is part of the order */
  const byHand = (cfg: NonNullable<typeof print>, materialId: number | null | undefined, key: string | null | undefined, machineId: string | null | undefined) =>
    machineId ? ` на ${pickOption(ix, 'print', materialId != null ? ix.items.get(materialId) : undefined, cfg, key, machineId)?.machine.shortName ?? ''}` : ''
  if (v.sheet) out.push(`аркуш ${v.sheet.widthMm} × ${v.sheet.heightMm} мм`)
  if (print && v.printKey) out.push(`${v.printKey}${byHand(print, v.materialId, v.printKey, v.machineId)}`)
  if (getParam(p, 'cut') && v.cutKey) out.push(v.cutKey)
  if (getParam(p, 'coating')) out.push(coatingText(v.coatingFrontId, v.coatingBackId, ix))
  if (getParam(p, 'binding')) {
    out.push(name(ix, bindingOf(p, v)?.itemId))
    const part = (title: string, x: PartValues | undefined, pages?: string) => {
      if (x) out.push([`${title}: ${name(ix, x.materialId)}`, x.printKey ?? '', coatingText(x.coatingFrontId, x.coatingBackId, ix), x.sheet ? `аркуш ${x.sheet.widthMm} × ${x.sheet.heightMm} мм` : '', pages ?? ''].filter(Boolean).join(', '))
    }
    part('обкладинка', v.parts?.cover)
    part('блок', v.parts?.block, `${v.parts?.block?.pages} стор.`)
    v.inserts?.forEach((x) => part('вставка', x, `${x.pages} стор. після ${x.afterPage}`))
  }
  if (v.shirt) {
    out.push(...Object.values(v.shirt.choice).filter(Boolean))
    // «Чоловіча: S 2, M 5»
    const { rows, cols, cell } = shirtTable(ix, getParam(p, 'shirt')!, v.shirt)
    for (const r of rows) {
      const sizes = cols.flatMap((c) => (v.shirt!.cells[String(cell(r, c)?.id)] ? `${c} ${v.shirt!.cells[String(cell(r, c)!.id)]}`.trim() : []))
      if (sizes.length) out.push(`${r ? `${r}: ` : ''}${sizes.join(', ')}`)
    }
    for (const x of v.places ?? []) out.push(`${placeName(x, v.places!).toLowerCase()} ${x.width} × ${x.height} мм`)
  }
  if (getParam(p, 'stretch')) {
    out.push(v.stretch ? 'з натяжкою' : 'без натяжки')
    if (v.stretch) out.push(name(ix, v.frameId), name(ix, v.fixingId))
  }
  for (const w of v.custom ?? []) out.push(workText(p, 'custom', w, ix))
  for (const w of v.post ?? []) out.push(workText(p, 'post', w, ix))
  if ((v.sets ?? 1) > 1 && p.templateKey !== 'booklet') out.push(`${formatInt(v.sets!)} компл.`)
  return out.filter(Boolean).join(' · ')
}

const STOCK = /(^|\.)(material|coatingFront|coatingBack)$|^(cup|frame|fixing|shirts)/

/** what leaves the stock: the same item in several rows is one line */
export function itemMaterials(calc: CalculateResponse): OrderItemMaterial[] {
  const sum = new Map<string, { qty: number; unit: string }>()
  for (const r of calc.rows) {
    if (!r.label || !r.qty || r.price === null || !STOCK.test(r.field)) continue
    const was = sum.get(r.label)
    sum.set(r.label, { qty: (was?.qty ?? 0) + r.qty, unit: r.unit ?? '' })
  }
  return [...sum].map(([n, x]) => ({ name: n, qty: `${x.qty.toLocaleString('uk-UA', { maximumFractionDigits: 2 })} ${x.unit}` }))
}

/** the same by the ids, for the reserve and the write-off */
export function itemConsumption(calc: CalculateResponse): Consumption[] {
  const sum = new Map<number, number>()
  for (const r of calc.rows) if (r.itemId && r.qty && r.price !== null && STOCK.test(r.field)) sum.set(r.itemId, (sum.get(r.itemId) ?? 0) + r.qty)
  return [...sum].map(([itemId, qty]) => ({ itemId, qty }))
}

/** pieces the customer gets */
export const itemQty = (p: P, v: CalcValues, calc: CalculateResponse) => (calc.quantity ?? 0) * (p.templateKey === 'booklet' ? 1 : Math.max(1, v.sets ?? 1))
/** the layouts of the design by the prints of the product; null — its files are uploaded without the editor */
export const designLayouts = (p: P, v: CalcValues, ix: SourceIndex) => designPlaces(p, v, ix)?.map((x) => v.design?.layouts.find((l) => placeId(l) === placeId(x))) ?? null
/** layouts of one order line: one per set; a booklet — one PDF and one per insert; goods and canvases — one per print */
export const expectedFiles = (p: P, v: CalcValues, ix: SourceIndex) => designPlaces(p, v, ix)?.length ?? (p.templateKey === 'booklet' ? 1 + (v.inserts?.length ?? 0) : Math.max(1, v.sets ?? 1))
/** the files of a design: every original by its print, the file for printing that the backend makes later */
export function designFiles(p: P, v: CalcValues, ix: SourceIndex): Pick<OrderItemFiles, 'layout' | 'design' | 'layouts' | 'print'> {
  const places = designPlaces(p, v, ix) ?? []
  const layouts = places.flatMap((x) => (v.design?.layouts.find((l) => placeId(l) === placeId(x))?.files ?? []).map((f) => ({ label: placeName(x, places), original: f.name, name: f.name, id: f.id })))
  const design = (v.shirt ? places.length : v.design) ? places.map((x) => placeName(x, places)).join('; ') : null
  if (!v.shirt) return { layout: layouts[0]?.name ?? null, design, layouts }
  const cfg = getParam(p, 'print')
  const shirt = Object.keys(v.shirt.cells).map((id) => ix.items.get(Number(id)))[0]
  const roll = cfg && pickOption(ix, 'print', shirt, cfg, v.printKey, v.machineId)?.machine.carrier === 'roll'
  return { layout: layouts[0]?.name ?? null, design, layouts, print: { label: `${roll ? 'Рулон' : 'Друк'} ${v.printKey ?? ''}`.trim(), name: null } }
}
export const needsVdp = (p: P, v: CalcValues) => Boolean(v.custom?.some((w) => getParam(p, 'custom')?.groups.find((g) => g.groupId === w.groupId)?.dataFile))

/** a line saved by the calculator of the constructor model; older lines have other parameters and start from the defaults */
export const storedConfig = (item: OrderItem | null | undefined): ItemCalcConfig | null => (item?.config && 'values' in item.config ? (item.config as unknown as ItemCalcConfig) : null)

/** «Наліпки круглі, вініл білий глянцевий» */
export function itemName(product: Pick<Product, 'name'>, values: CalcValues, ix: SourceIndex): string {
  const material = mainMaterial(values, ix)
  return material ? `${product.name}, ${/^[А-ЯІЇЄҐ][а-яіїєґ]/.test(material) ? material.charAt(0).toLowerCase() + material.slice(1) : material}` : product.name
}

/** the calculated product as a line of the order or of the cart, with a snapshot of its price */
export function makeItem({ product, ix, values, calc, id, discount = { value: 0, reason: '' }, files = [], vdpFile = null }: { product: Product; ix: SourceIndex; values: CalcValues; calc: CalculateResponse; id?: string; discount?: Discount; files?: LayoutFile[]; vdpFile?: VdpFile | null }): OrderItem {
  const total = calc.total ?? 0
  // the files of goods and canvases are part of the design; an older line may have a file without it
  const sides = files.length ? null : designLayouts(product, values, ix)
  const used = sides ? [] : files
  const sold: CalcValues = values.design ? { ...values, design: { ...values.design, scene: designScene(product, values, ix) ?? values.design.scene } } : values
  const cut = product.templateKey === 'sticker' && cutTypeOf(product, values, ix) !== ''
  return {
    id: id ?? crypto.randomUUID(),
    name: itemName(product, values, ix),
    params: itemParams(product, values, ix),
    qty: itemQty(product, values, calc),
    unit: 'шт',
    // line total before the manual line discount (ItemsCard shows price − discount)
    price: total,
    discount: Math.min(discount.value, total),
    layoutOk: sides ? sides.length > 0 && sides.every(layoutReady) : used.length > 0,
    preflightOk: sides ? sides.length > 0 && sides.every(layoutOk) : used.length > 0 && used.every((f) => f.preflight?.ok),
    imposeOk: false,
    materials: itemMaterials(calc),
    consumption: itemConsumption(calc),
    files: { ...(sides ? designFiles(product, values, ix) : { layout: used[0]?.name ?? null, ...(used[0]?.url ? { layoutUrl: used[0].url } : {}) }), imposition: null, ...(cut ? { cutting: null, map: null } : {}) },
    minutes: calc.minutes,
    work: calc.work ?? null,
    productId: product.id,
    config: { values: sold, discount, files: used, vdpFile, calc } satisfies ItemCalcConfig as unknown as Record<string, unknown>,
  }
}
